import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { buildPrompt, type FloorPlanRequest } from './floor-plan-prompt';

const TIMEOUT_MS = 60_000;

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
      this.client = new OpenAI({ apiKey, timeout: TIMEOUT_MS });
    }
    return this.client;
  }

  /** Generates one drawing and returns it as base64-encoded PNG. */
  async generate(input: FloorPlanRequest): Promise<string> {
    const ai = this.getClient();
    const model = this.config.getOrThrow<string>('openai.imageModel');
    const prompt = buildPrompt(input);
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

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      // Empty response usually means the request was content-filtered.
      throw new ServiceUnavailableException(
        'The model did not return an image. Please try again.',
      );
    }
    return b64;
  }
}
