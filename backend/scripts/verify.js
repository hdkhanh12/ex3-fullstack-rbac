const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const mongoose = require('mongoose');
const newman = require('newman');
const collection = require('../../postman/Ex3-RBAC-T01-T24.postman_collection.json');

const host = '127.0.0.1';

async function freePort() {
  const server = createServer().listen(0, host);
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function initiateReplicaSet(port, process) {
  let lastError;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (process.exitCode !== null) throw new Error('MongoDB đã thoát khi khởi động.');
    const client = new mongoose.mongo.MongoClient(`mongodb://${host}:${port}/admin?directConnection=true`, { serverSelectionTimeoutMS: 400 });
    try {
      await client.connect();
      const admin = client.db('admin');
      const hello = await admin.command({ hello: 1 });
      if (hello.isWritablePrimary) return;
      if (!hello.setName && !(await admin.command({ replSetGetStatus: 1 }).catch(() => null))) {
        await admin.command({ replSetInitiate: { _id: 'ex3test', members: [{ _id: 0, host: `${host}:${port}` }] } });
      }
    } catch (error) {
      lastError = error;
    } finally {
      await client.close();
    }
    await delay(250);
  }
  throw new Error('MongoDB replica set không bầu được primary.', { cause: lastError });
}

async function runCollection(baseUrl, passwords) {
  const values = Object.entries({ baseUrl, ...passwords }).map(([key, value]) => ({ key, value, enabled: true }));
  const summary = await new Promise((resolve, reject) => newman.run({
    collection, environment: { values }, reporters: [], timeoutRequest: 20000
  }, (error, result) => error ? reject(error) : resolve(result)));
  for (const entry of summary.run.executions) {
    const id = /^T\d{2}/.exec(entry.item.name)?.[0];
    if (id) console.log(id, entry.response?.code ?? 'NO_RESPONSE', entry.assertions.every((item) => !item.error) ? 'PASS' : 'FAIL');
  }
  for (const entry of summary.run.failures) console.error(entry.source?.name, entry.error.name, entry.error.message);
  assert.equal(summary.run.failures.length, 0, 'Postman có assertion thất bại.');
  const { requests, assertions } = summary.run.stats;
  console.log(`Postman: ${requests.total} requests, ${assertions.total} assertions, ${assertions.failed} failed.`);
}

async function main() {
  const parent = path.resolve(tmpdir());
  const directory = await mkdtemp(path.join(parent, 'it4409-ex3-'));
  let mongod;
  let http;
  try {
    const port = await freePort();
    const frontend = `http://${host}:${await freePort()}`;
    mongod = spawn(process.env.EX3_MONGOD_EXE || 'mongod', [
      '--dbpath', directory, '--replSet', 'ex3test', '--bind_ip', host, '--port', String(port)
    ], { windowsHide: true, stdio: 'ignore' });
    await once(mongod, 'spawn');
    await initiateReplicaSet(port, mongod);
    Object.assign(process.env, {
      MONGODB_URI: `mongodb://${host}:${port}/it4409_rbac?replicaSet=ex3test`,
      JWT_SECRET: randomBytes(32).toString('hex'), CORS_ORIGINS: frontend,
      SEED_STUDENT_EMAIL: '', SEED_STUDENT_NAME: '', SEED_STUDENT_PASSWORD: ''
    });
    const passwords = {};
    for (const account of ['admin', 'manager', 'auditor', 'member']) {
      const value = 'Test@4-' + randomBytes(20).toString('hex');
      process.env[`SEED_${account.toUpperCase()}_PASSWORD`] = value;
      passwords[`${account}Password`] = value;
    }
    await require('../seed').seed();
    http = require('../app').listen(0, host);
    await once(http, 'listening');
    const url = `http://${host}:${http.address().port}`;
    assert.equal((await fetch(url + '/health')).status, 200);
    const checkCors = (origin) => fetch(url + '/api/v1/auth/tokens', {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
    });
    const allowed = await checkCors(frontend);
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), frontend);
    assert.equal((await checkCors('https://other.example')).headers.get('Access-Control-Allow-Origin'), null);
    console.log('Health và preflight CORS: PASS.');
    await runCollection(url + '/api/v1', passwords);
    if (process.env.EX3_PLAYWRIGHT_CORE) {
      await require('./verify-ui').verifyUi({ frontend, baseUrl: url + '/api/v1', passwords });
    }
  } finally {
    if (http) await new Promise((resolve) => http.close(resolve));
    await mongoose.disconnect();
    if (mongod?.pid && mongod.exitCode === null && !mongod.signalCode) {
      const exited = once(mongod, 'exit');
      mongod.kill();
      await exited;
    }
    if (path.dirname(path.resolve(directory)) === parent && path.basename(directory).startsWith('it4409-ex3-')) {
      await rm(directory, { recursive: true, force: true, maxRetries: 4 });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
