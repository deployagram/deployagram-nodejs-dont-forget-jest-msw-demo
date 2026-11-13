import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { SchemaRegistry } from '@kafkajs/confluent-schema-registry';
import { recordConsumedMessages } from '@deployagram/kafkajs';
import { DiagramLoggerClient } from '@deployagram/logger-client';
import type { HttpRecorder } from '@deployagram/msw';
import type { StartedKafkaContainer } from '@testcontainers/kafka';
import type { StartedTestContainer } from 'testcontainers';
import { startApplication, type RunningApplication } from '../src/app.js';
import {
  brokersOf,
  createTopic,
  networkBootstrapServersOf,
  produce,
  SUGGESTIONS_TOPIC,
  startKafka,
  waitUntilBrokerReady,
} from './support/kafka.js';
import {
  networkSchemaRegistryUrlOf,
  registerSuggestionSchema,
  schemaRegistryUrlOf,
  startSchemaRegistry,
} from './support/schema-registry.js';
import { EMAIL_PATH, EMAILER_BASE_URL, EMAILER_CALLEE, EmailerStub } from './support/emailer-stub.js';
import { useDeployagram } from './support/deployagram.js';
import { waitFor } from './support/wait-for.js';

/** The suggestion written to the topic. */
const SUGGESTION_MESSAGE = {
  email: 'vitest@nodejs.com',
  suggestion: {
    name: 'Refactoring',
    edition: '1st',
    format: 'paperback',
    authors: ['Fowler Martin', 'Beck Kent'],
  },
};

/** The email the application should send for that suggestion. Authors are reduced to surnames. */
const EXPECTED_EMAIL = {
  email: 'vitest@nodejs.com',
  subject: "Don't forget to check this out!",
  body: "We think you've recently considered Refactoring (Fowler, Beck). The 1st edition is available in paperback!",
};

describe('SuggestionProcessingTest', () => {
  let kafka: StartedKafkaContainer;
  let schemaRegistry: StartedTestContainer;
  let registry: SchemaRegistry;
  let schemaId: number;
  let emailer: EmailerStub;
  let recorder: HttpRecorder | undefined;
  let application: RunningApplication;
  let brokers: string[];
  let logger: DiagramLoggerClient;

  // Hooks that must run before the Deployagram adapter's: the recorder is flushed before the test's end is
  // marked, and the application stops before the environment does.
  afterEach(async () => {
    await recorder?.flush();
  });
  afterAll(async () => {
    recorder?.stop();
    emailer?.stop();
    await application?.stop();
    await schemaRegistry?.stop();
    await kafka?.stop();
  });

  // Finds or starts the Collector. There is no Proxy: the HTTP calls are stubbed in-process with MSW.
  const deployagram = useDeployagram({
    name: 'SuggestionProcessingTest',
    environment: { proxy: false },
  });

  beforeAll(async () => {
    // Unique names per run, so a run never reaches another run's containers.
    const suffix = randomUUID().slice(0, 8);
    const kafkaAlias = `dontforget-kafka-${suffix}`;
    const registryAlias = `dontforget-schema-registry-${suffix}`;

    kafka = await startKafka(kafkaAlias);
    brokers = brokersOf(kafka);
    await waitUntilBrokerReady(brokers);
    await createTopic(brokers, SUGGESTIONS_TOPIC);

    schemaRegistry = await startSchemaRegistry(registryAlias, kafkaAlias);
    const schemaRegistryUrl = schemaRegistryUrlOf(schemaRegistry);
    registry = new SchemaRegistry({ host: schemaRegistryUrl });
    schemaId = await registerSuggestionSchema(registry);

    // The Collector reads each consumed record from the broker and decodes it with the registry.
    logger = new DiagramLoggerClient({ baseUrl: deployagram.collectorUrl });
    await logger.configureKafkaBroker(networkBootstrapServersOf(kafkaAlias));
    await logger.configureSchemaRegistry(networkSchemaRegistryUrlOf(registryAlias));

    // The Collector and the Schema Registry are real servers, so their calls pass through MSW to them.
    emailer = new EmailerStub();
    recorder = emailer.start({
      logger,
      caller: 'DontForget',
      passThroughUrls: [deployagram.collectorUrl, schemaRegistryUrl],
    });

    application = await startApplication({
      kafkaBrokers: brokers,
      schemaRegistryUrl,
      emailerBaseUrl: EMAILER_BASE_URL,
      wrapEachMessage: (handler) => recordConsumedMessages({ logger, consumingApp: 'DontForget' }, handler),
    });
  }, 180_000);

  beforeEach(() => {
    emailer.clear();
  });

  it('messageIsProcessed', async () => {
    await whenMessageArrivesOnKafka();

    await thenEmailerIsCalled();
  });

  async function whenMessageArrivesOnKafka(): Promise<void> {
    const value = await registry.encode(schemaId, SUGGESTION_MESSAGE);
    await produce(brokers, SUGGESTIONS_TOPIC, value);
  }

  async function thenEmailerIsCalled(): Promise<void> {
    await waitFor(
      () => {
        const calls = emailer.requests();
        expect(calls).toHaveLength(1);
        expect(calls[0]!.method).toBe('POST');
        expect(calls[0]!.path).toBe(EMAIL_PATH);
        expect(calls[0]!.contentType).toBe('application/json');
        expect(calls[0]!.accept).toBe('application/json');
        expect(calls[0]!.body).toEqual(EXPECTED_EMAIL);
      },
      { timeout: 5_000, interval: 100 },
    );
    // The recorder reports the Emailer as a callee under this name.
    expect(EMAILER_CALLEE).toMatch(/:Emailer$/);
  }
});
