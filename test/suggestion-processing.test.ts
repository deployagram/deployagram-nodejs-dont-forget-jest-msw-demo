import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { SchemaRegistry } from '@kafkajs/confluent-schema-registry';
import type { StartedKafkaContainer } from '@testcontainers/kafka';
import { Network, type StartedNetwork, type StartedTestContainer } from 'testcontainers';
import { randomUUID } from 'node:crypto';
import { startApplication, type RunningApplication } from '../src/app.js';
import { brokersOf, createTopic, produce, SUGGESTIONS_TOPIC, startKafka, waitUntilBrokerReady } from './support/kafka.js';
import { registerSuggestionSchema, schemaRegistryUrlOf, startSchemaRegistry } from './support/schema-registry.js';
import { EMAIL_PATH, EMAILER_BASE_URL, EmailerStub } from './support/emailer-stub.js';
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
  let network: StartedNetwork;
  let kafka: StartedKafkaContainer;
  let schemaRegistry: StartedTestContainer;
  let registry: SchemaRegistry;
  let schemaId: number;
  let emailer: EmailerStub;
  let application: RunningApplication;
  let brokers: string[];

  beforeAll(async () => {
    // Unique names per run, so a run never reaches another run's containers.
    const suffix = randomUUID().slice(0, 8);
    const kafkaAlias = `dontforget-kafka-${suffix}`;
    const registryAlias = `dontforget-schema-registry-${suffix}`;

    network = await new Network().start();
    kafka = await startKafka(network, kafkaAlias);
    brokers = brokersOf(kafka);
    await waitUntilBrokerReady(brokers);
    await createTopic(brokers, SUGGESTIONS_TOPIC);

    schemaRegistry = await startSchemaRegistry(network, registryAlias, kafkaAlias);
    const schemaRegistryUrl = schemaRegistryUrlOf(schemaRegistry);
    registry = new SchemaRegistry({ host: schemaRegistryUrl });
    schemaId = await registerSuggestionSchema(registry);

    // The Schema Registry is a real server, so its calls pass through MSW to it.
    emailer = new EmailerStub();
    emailer.start([schemaRegistryUrl]);

    application = await startApplication({
      kafkaBrokers: brokers,
      schemaRegistryUrl,
      emailerBaseUrl: EMAILER_BASE_URL,
    });
  }, 180_000);

  beforeEach(() => {
    emailer.clear();
  });

  afterAll(async () => {
    emailer?.stop();
    await application?.stop();
    await schemaRegistry?.stop();
    await kafka?.stop();
    await network?.stop();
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
  }
});
