import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providers, toMsisdn } from './providers.js';

const reply = (status, json) => async (url, init) => { reply.last = { url, init }; return { ok: status < 300, status, json: async () => json }; };

test('phone numbers become 255... digits', () => {
  assert.equal(toMsisdn('0712 345 678'), '255712345678');
  assert.equal(toMsisdn('+255712345678'), '255712345678');
  assert.throws(() => toMsisdn('123'));
});

test('Beem SMS: basic auth, sender "Velaro Events" by default, 255 number', async () => {
  await providers.sms({ apiKey: 'k', secretKey: 's' }, { phone: '+255712345678', body: 'Asante' },
    reply(200, { successful: true, code: 100, message: 'Message Submitted Successfully' }));
  const { url, init } = reply.last;
  assert.equal(url, 'https://apisms.beem.africa/v1/send');
  assert.equal(init.headers.Authorization, 'Basic ' + Buffer.from('k:s').toString('base64'));
  const b = JSON.parse(init.body);
  assert.equal(b.source_addr, 'Velaro Events');
  assert.equal(b.message, 'Asante');
  assert.deepEqual(b.recipients, [{ recipient_id: 1, dest_addr: '255712345678' }]);
});

test('Beem SMS: a saved sender ID wins over the default', async () => {
  await providers.sms({ apiKey: 'k', secretKey: 's', senderId: 'OTHER' }, { phone: '0712345678', body: 'x' }, reply(200, { successful: true, code: 100 }));
  assert.equal(JSON.parse(reply.last.init.body).source_addr, 'OTHER');
});

test('Beem SMS: errors carry Beem\'s code and message', async () => {
  await assert.rejects(
    providers.sms({ apiKey: 'k', secretKey: 's' }, { phone: '0712345678', body: 'x' }, reply(200, { successful: false, code: 111, message: 'Invalid Sender Id' })),
    /code 111: Invalid Sender Id/);
  await assert.rejects(
    providers.sms({ apiKey: 'k', secretKey: 's' }, { phone: '0712345678', body: 'x' }, reply(401, {})),
    /Beem SMS 401/);
  await assert.rejects(providers.sms({}, { phone: '0712345678', body: 'x' }), /keys not set/);
});
