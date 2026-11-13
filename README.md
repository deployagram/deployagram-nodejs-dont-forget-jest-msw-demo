# Deployagram Node.js Don't Forget demo (Jest, MSW)

The application reads suggestions from a Kafka topic, `ORG_ctm_01m1j08sx96792d2tysabvyadp__COLON__SuppliedSuggestionsTopic`,
and sends an email for each one by calling the Emailer over HTTP (`POST /Emailer/email`). Each message is
Avro, with its schema held in Confluent Schema Registry.

This is the MSW version of the demo. The service test stubs the Emailer in-process with MSW, so no Proxy and
no HTTP server are needed. `@deployagram/msw` records the stubbed calls to the Collector in the same format the
Proxy uses. The Proxy versions are `deployagram-nodejs-dont-forget-jest-proxy-demo` and
`deployagram-nodejs-dont-forget-mocha-proxy-demo`. The Nock version is `deployagram-nodejs-dont-forget-mocha-nock-demo`.

## Status

- [x] Service test: `test/suggestion-processing.test.ts`. The Emailer is stubbed with MSW, and the calls are
  recorded to the Collector.
- [x] Application: `src/app.ts` reads the topic with `kafkajs`, decodes each Avro message with the Schema
  Registry, and posts each email to the Emailer.
- [x] Kafka instrumentation: the service test reports each consumed record to the Collector with
  `@deployagram/kafkajs`.
- [x] No Deployagram code in the application.

## Tests

```bash
npm install
npm test
```

Docker must be running. The `.env` file holds the licence key and cloud credentials, and the `.deployagram` licence file goes in this folder. See [Licence](#licence).

The service test uses `test/support/deployagram.ts`, a Jest adapter over `@deployagram/core`. It finds or starts
the Collector with `proxy: false`, so no Proxy is started. The Collector must be in runtime configuration mode.

`test/support/emailer-stub.ts` stubs the Emailer with MSW's `setupServer`, and calls `recordHttp` from
`@deployagram/msw`, with the Emailer as the callee. The Collector and the Schema Registry pass through MSW to their
real servers.

## Decisions

- **MSW 2.11.0.** Jest runs in CommonJS mode, without the ESM flag. MSW 3 is ES-only. MSW 2.12 and later depend on
  `rettime`, which is also ES-only, so Jest's CommonJS mode can't load them either. 2.11.0 has the `server.events`
  API that the recorder uses, and no ES-only dependency.

- **Jest with CommonJS.** `jest.config.mjs` compiles the TypeScript with `@swc/jest` to CommonJS. The Deployagram
  packages ship CommonJS builds, so the tests need no flag.

- **Hook order.** Jest runs the `afterEach` hooks in declaration order. The recorder is flushed before the test's
  end is marked, so each test's entries land in its own marker.

- **Kafka image.** `apache/kafka-native` does not work with testcontainers' Kafka module, which starts the broker
  with `/etc/confluent/docker/run`. That script is only in Confluent's images, so the tests use
  `confluentinc/cp-kafka:7.6.1` in KRaft mode.

- **Avro with Confluent Schema Registry.** The message follows `test/resources/avro/dont_forget_message.avsc`, the
  schema the Java Don't Forget demo uses. The value is registered under the subject
  `ORG_ctm_01m1j08sx96792d2tysabvyadp__COLON__SuppliedSuggestionsTopic-value`.

- **The recipient is in the request body.** The Emailer is called as `POST /Emailer/email`, with the email address
  in the JSON body.

## Licence

The tests need a Deployagram licence. The licence is not in this repository. Get your own at [deployagram.com](https://deployagram.com), then put these two local files in this folder. Git ignores both:

- `.env` with `DEPLOYAGRAM_LICENSE_KEY=<your key>`, and the cloud credentials if the tests use them
- `.deployagram`, the licence file that comes with your key

Without a licence the Proxy or Collector stops at start-up, and the tests fail.
