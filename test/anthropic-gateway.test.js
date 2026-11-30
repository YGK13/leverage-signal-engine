// ============================================================
// AI GATEWAY WIRING TEST (no network)
// Proves lib/anthropic.js talks to Vercel AI Gateway: the Messages
// URL, the gateway key in x-api-key, the creator/model slug and the
// unchanged request shape. A stand-in fetch captures the call.
// ============================================================

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

delete process.env.ANTHROPIC_MODEL;
const { AI_GATEWAY_BASE_URL, CONFIG, DEFAULT_MODEL, toGatewayModel } = await import('../config.js');
const { call, createGatewayClient } = await import('../lib/anthropic.js');

function fakeGateway(text) {
  const calls = [];
  const fetchStub = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body ?? '{}')) });
    return new Response(
      JSON.stringify({
        id: 'msg_test', type: 'message', role: 'assistant', model: CONFIG.anthropicModel,
        content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { calls, fetchStub };
}

describe('lib/anthropic.js through Vercel AI Gateway', () => {
  it('defaults to the gateway base URL and a creator/model slug', () => {
    assert.equal(AI_GATEWAY_BASE_URL, 'https://ai-gateway.vercel.sh');
    assert.equal(DEFAULT_MODEL, 'anthropic/claude-opus-5.5');
    assert.equal(CONFIG.anthropicModel, 'anthropic/claude-opus-5.5');
  });

  it('maps known bare Anthropic ids to the same model and refuses unknown ones', () => {
    assert.equal(toGatewayModel('claude-opus-4-7'), 'anthropic/claude-opus-5.5');
    assert.equal(toGatewayModel('claude-opus-5-5'), 'anthropic/claude-opus-5.5');
    assert.equal(toGatewayModel('claude-sonnet-5'), 'anthropic/claude-sonnet-5.5');
    assert.equal(toGatewayModel('anthropic/claude-sonnet-5.5'), 'anthropic/claude-sonnet-5.5');
    assert.equal(toGatewayModel('claude-3-5-sonnet-latest'), null);
  });

  it('refuses to build a client without AI_GATEWAY_API_KEY', () => {
    assert.throws(() => createGatewayClient({ apiKey: '' }), /AI_GATEWAY_API_KEY/);
  });

  it('sends the unchanged Messages request to the gateway with the gateway key', async () => {
    const { calls, fetchStub } = fakeGateway('{"ok":true}');
    const client = createGatewayClient({ apiKey: 'test-gateway-key', fetch: fetchStub });

    const text = await call({ system: 'SYSTEM', user: 'USER', maxTokens: 2048, client });

    assert.equal(text, '{"ok":true}');
    assert.equal(calls.length, 1);
    const [c] = calls;
    assert.equal(c.url, 'https://ai-gateway.vercel.sh/v1/messages');
    assert.equal(c.headers.get('x-api-key'), 'test-gateway-key');
    assert.equal(c.body.model, 'anthropic/claude-opus-5.5');
    assert.equal(c.body.max_tokens, 16000);
    assert.equal(c.body.system, 'SYSTEM');
    assert.deepEqual(c.body.messages, [{ role: 'user', content: 'USER' }]);
    assert.equal(c.body.temperature, undefined);
  });
});
