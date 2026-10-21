import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { contact_messages } from '../../generated/prisma/client';

export class CrmDeliveryError extends Error {
  constructor(public readonly code: 'conflict' | 'rejected' | 'uncertain') {
    super('CRM intake did not acknowledge this enquiry');
  }
}

@Injectable()
export class Diarch360Adapter {
  constructor(private readonly config: ConfigService) {}

  assertConfigured(): { baseUrl: string; token: string } {
    const enabled = this.config.get<boolean>('diarch360.enabled');
    const baseUrl = this.config.get<string>('diarch360.baseUrl') ?? '';
    const token = this.config.get<string>('diarch360.token') ?? '';
    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      throw new ServiceUnavailableException(
        'CRM handoff is not configured; enquiry remains saved locally',
      );
    }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (
      !enabled ||
      token.length < 32 ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    ) {
      throw new ServiceUnavailableException(
        'CRM handoff is not configured; enquiry remains saved locally',
      );
    }
    return { baseUrl: url.origin, token };
  }

  async send(contact: contact_messages): Promise<{ leadId: string }> {
    const { baseUrl, token } = this.assertConfigured();
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/internal/grihabandhu/leads`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          'content-type': 'application/json',
          'x-grihabandhu-token': token,
        },
        body: JSON.stringify({
          externalInquiryId: contact.id,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          city: contact.city,
          plotSize: contact.plot_size,
          helpType: contact.help_type,
          intent: contact.intent,
          source: contact.source,
          timeframe: contact.timeframe,
          message: contact.message,
          consentToContact: contact.consent_to_contact,
        }),
      });
    } catch {
      throw new CrmDeliveryError('uncertain');
    }
    if (!response.ok)
      throw new CrmDeliveryError(
        response.status === 409
          ? 'conflict'
          : response.status >= 500 || response.status === 429
            ? 'uncertain'
            : 'rejected',
      );
    const body: unknown = await response.json().catch(() => null);
    if (
      !body ||
      typeof body !== 'object' ||
      !('leadId' in body) ||
      typeof body.leadId !== 'string' ||
      !/^[a-f0-9]{24}$/.test(body.leadId) ||
      !('externalInquiryId' in body) ||
      body.externalInquiryId !== contact.id
    )
      throw new CrmDeliveryError('uncertain');
    return { leadId: body.leadId };
  }
}
