import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI, { toFile } from 'openai';
import {
  buildPrompt,
  isOverlayDrawingType,
  type FloorPlanRequest,
} from './floor-plan-prompt';

const TIMEOUT_MS = 90_000;

// Retries are load-bearing, not padding. Do not set this to 0.
//
// The observed failure is not a timeout — it is a fast `520 status code (no
// body)` from the image API's edge, ~24s in, on one call out of a concurrent
// handful. The SDK retries >=500, 429, 408 and 409 with backoff and honours
// Retry-After, so with retries on, that floor draws on attempt two; with them
// off it is silently dropped and the customer gets a two-storey plan with one
// drawing. Reasoning that "a call that times out at 90s will not succeed on
// attempt two" was true of timeouts and wrong about the errors that actually
// happen.
//
// This does mean a pathological drawing can occupy 3 × TIMEOUT_MS. The bound on
// a generate is the caller's request timeout, not arithmetic here — and a floor
// lost to it is now listed in the plan's `floors` and redrawable on its own.
const MAX_RETRIES = 2;

// Exported for the test that guards MAX_RETRIES: asserting on the constructed
// client would mean mocking the openai module, and a require()-style import is
// forbidden here.
export function clientOptions(apiKey: string): {
  apiKey: string;
  timeout: number;
  maxRetries: number;
} {
  return { apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES };
}

// gpt-image only accepts a fixed set of sizes, so snap the plot's width:depth to
// the closest one — otherwise a 30x40 plot gets drawn into a square canvas and
// the model distorts the layout to fill it. (Migrated from the agents feature.)
const SIZES: Array<{
  value: '1024x1024' | '1536x1024' | '1024x1536';
  ratio: number;
}> = [
  { value: '1024x1536', ratio: 1024 / 1536 }, // portrait
  { value: '1024x1024', ratio: 1 }, // square
  { value: '1536x1024', ratio: 1536 / 1024 }, // landscape
];

export function pickSize(
  plotWidth: number,
  plotDepth: number,
): (typeof SIZES)[number]['value'] {
  const target = plotWidth / plotDepth;
  return SIZES.reduce((best, candidate) =>
    Math.abs(candidate.ratio - target) < Math.abs(best.ratio - target)
      ? candidate
      : best,
  ).value;
}

// Thin, injectable wrapper over the OpenAI image API. One drawing per call.
@Injectable()
export class FloorPlanImageService {
  private readonly logger = new Logger(FloorPlanImageService.name);
  private client: OpenAI | null = null;

  constructor(private readonly config: ConfigService) {}

  private getClient(): OpenAI {
    const apiKey = this.config.getOrThrow<string>('openai.apiKey');
    if (!apiKey) {
      throw new ServiceUnavailableException('AI planner is not configured.');
    }
    if (!this.client) {
      this.client = new OpenAI(clientOptions(apiKey));
    }
    return this.client;
  }

  /** Generates one drawing from text only and returns base64-encoded PNG. */
  async generate(input: FloorPlanRequest): Promise<string> {
    const ai = this.getClient();
    const model = this.config.getOrThrow<string>('openai.imageModel');
    const prompt = buildPrompt({ ...input, fromReference: false });
    const size = pickSize(input.plotWidth, input.plotDepth);

    this.logger.log(
      `generate model=${model} size=${size} floor="${input.floorLabel}" type=${input.drawingType}`,
    );

    const response = await ai.images.generate({
      model,
      prompt,
      size,
      output_format: 'png',
    });

    return readB64(response.data?.[0]?.b64_json);
  }

  /**
   * Overlay drawings (electrical / plumbing / vastu) from a base floor-plan
   * PNG so walls and room layout stay aligned. Falls back to text generate if
   * the edit path fails (content filter, unsupported size, etc.).
   */
  async generateAligned(
    input: FloorPlanRequest,
    baseImageBase64: string | null,
  ): Promise<string> {
    if (
      !baseImageBase64 ||
      !isOverlayDrawingType(input.drawingType) ||
      input.drawingType === 'elevation'
    ) {
      return this.generate(input);
    }

    try {
      return await this.editFromReference(baseImageBase64, input);
    } catch (err) {
      this.logger.warn(
        `editFromReference failed for ${input.floorLabel}/${input.drawingType}: ${String(err)}; falling back to text generate`,
      );
      return this.generate(input);
    }
  }

  /** Edit a base floor plan into an overlay drawing of the requested type. */
  async editFromReference(
    baseImageBase64: string,
    input: FloorPlanRequest,
  ): Promise<string> {
    const ai = this.getClient();
    const model = this.config.getOrThrow<string>('openai.imageModel');
    const prompt = buildPrompt({ ...input, fromReference: true });
    const size = pickSize(input.plotWidth, input.plotDepth);

    this.logger.log(
      `edit model=${model} size=${size} floor="${input.floorLabel}" type=${input.drawingType} (from reference)`,
    );

    const image = await toFile(
      Buffer.from(baseImageBase64, 'base64'),
      `floor-${input.floorLabel.replace(/\s+/g, '-').toLowerCase()}.png`,
      { type: 'image/png' },
    );

    // gpt-image-2 always uses high fidelity on image inputs and rejects
    // `input_fidelity` with 400. Older gpt-image-1* models still accept it.
    const response = await ai.images.edit({
      model,
      image,
      prompt,
      size,
      output_format: 'png',
      ...inputFidelityFor(model),
    });

    return readB64(response.data?.[0]?.b64_json);
  }
}

/** Only models that document the parameter; omit for gpt-image-2+. */
function inputFidelityFor(
  model: string,
): { input_fidelity: 'high' } | Record<string, never> {
  if (/^gpt-image-1(\b|$|-)/.test(model) || model === 'chatgpt-image-latest') {
    return { input_fidelity: 'high' };
  }
  return {};
}

function readB64(b64: string | undefined): string {
  if (!b64) {
    // Empty response usually means the request was content-filtered.
    throw new ServiceUnavailableException(
      'The model did not return an image. Please try again.',
    );
  }
  return b64;
}
