import { afterAll, afterEach, beforeAll, beforeEach, expect } from '@jest/globals';
import { createDeployagramSuite, type DeployagramSuiteOptions } from '@deployagram/core';

/**
 * The Jest adapter for @deployagram/core: wires the suite into Jest's hooks. The core starts or finds
 * the Collector and the Proxy, posts the Proxy configuration, and marks each test's end.
 */
export function useDeployagram(options: DeployagramSuiteOptions) {
  const suite = createDeployagramSuite(options);

  beforeAll(() => suite.beforeAll(), 180_000);
  beforeEach(() => suite.beforeEach());
  afterEach(() => suite.afterEach(testNameWithoutSuite(options.name)));
  afterAll(() => suite.stop());

  return suite;
}

/**
 * Jest's current test name is the describe name and the test name, joined by a space. The core marks
 * "<suite>.<test>", so this takes off the describe name.
 */
function testNameWithoutSuite(suiteName: string): string {
  const fullName = expect.getState().currentTestName ?? '';
  const prefix = `${suiteName} `;
  return fullName.startsWith(prefix) ? fullName.slice(prefix.length) : fullName;
}
