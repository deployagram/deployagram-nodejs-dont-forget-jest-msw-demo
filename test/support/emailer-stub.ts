import { http, HttpResponse, passthrough } from 'msw';
import { setupServer } from 'msw/node';
import type { DiagramLogger } from '@deployagram/api';
import { recordHttp, type HttpRecorder } from '@deployagram/msw';

/** The Emailer, as the application calls it. MSW stubs this address in-process, so nothing listens there. */
export const EMAILER_BASE_URL = 'http://localhost:9050';
/** The Emailer's path. The recipient's address is in the JSON body, not the path. */
export const EMAIL_PATH = '/Emailer/email';
/** The name the Emailer has in Deployagram, shown on the diagram. */
export const EMAILER_CALLEE = 'ORG_ctm_01m2zttafctbr81r36aem7z8qw:Emailer';

export interface ReceivedRequest {
  method: string;
  path: string;
  contentType: string | null;
  accept: string | null;
  body: unknown;
}

/**
 * The Emailer, stubbed in-process with MSW. It answers POST /Emailer/email with 204 and keeps each request for
 * the test to check. Calls to the given URLs (the Collector, the Schema Registry) pass through to their servers.
 */
export class EmailerStub {
  private readonly server = setupServer(
    http.post(`${EMAILER_BASE_URL}${EMAIL_PATH}`, async ({ request }) => {
      const text = await request.text();
      this.received.push({
        method: request.method,
        path: new URL(request.url).pathname,
        contentType: request.headers.get('content-type'),
        accept: request.headers.get('accept'),
        body: text ? JSON.parse(text) : undefined,
      });
      return new HttpResponse(null, { status: 204 });
    }),
  );
  private readonly received: ReceivedRequest[] = [];

  /** Starts stubbing, and records each call to the Collector. Returns the recorder. */
  start(options: { logger: DiagramLogger; caller: string; passThroughUrls: string[] }): HttpRecorder {
    this.server.use(...options.passThroughUrls.map((url) => http.all(`${url}/*`, () => passthrough())));
    const recorder = recordHttp(this.server, {
      logger: options.logger,
      caller: options.caller,
      callees: [{ name: EMAILER_CALLEE, urlPrefix: EMAILER_BASE_URL }],
    });
    this.server.listen({ onUnhandledRequest: 'error' });
    return recorder;
  }

  requests(): ReadonlyArray<ReceivedRequest> {
    return this.received;
  }

  clear(): void {
    this.received.length = 0;
  }

  stop(): void {
    this.server.close();
  }
}
