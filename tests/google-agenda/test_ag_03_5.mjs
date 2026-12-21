import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.argv[2] || process.cwd();
const DIST = process.argv[3] || path.join(REPO, '.tmp_ag035_dist');

const googleToken = await import(path.join(DIST, 'google-token.js'));
const googleSeg = await import(path.join(DIST, '_google_seguro.js'));

const VALID_KEY_B64 = crypto.randomBytes(32).toString('base64');
const VALID_KEY_HEX = crypto.randomBytes(32).toString('hex');
const ORIGIN = 'https://tempus-mu-three.vercel.app';
const CAL_DITO = 'dito-cal-id-teste';
const USER_A = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'ana.ficticia@teste.invalid', email_confirmed_at: '2026-01-01T00:00:00Z' };

function makeJwt(payload) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${h}.${p}.sig`;
}
const JWT_A = makeJwt({ sub: USER_A.id, aal: 'aal1' });

function makeRes() {
  const out = { statusCode: 0, headers: {}, body: null };
  return {
    out,
    res: {
      setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
      status(n) {
        out.statusCode = n;
        return {
          json(b) { out.body = b; },
          end(b) { out.body = b ?? null; },
        };
      },
    },
  };
}

function makeMockDb(tables, rlsUserId = null) {
  const getRows = (t) => (tables[t] ||= []);
  function makeQuery(table) {
    const filters = [];
    let mode = 'select';
    let payload = null;
    let returning = false;
    const match = (r) => {
      if (rlsUserId && table === 'tasks' && r.user_id !== rlsUserId) return false;
      return filters.every(([op, k, v]) => (op === 'is' ? r[k] === v : r[k] === v));
    };
    const exec = () => {
      const rows = getRows(table);
      if (mode === 'insert') {
        if (table === 'google_event_links') {
          const dupRef = rows.some((r) => r.user_id === payload.user_id && r.kind === payload.kind && r.ref_key === payload.ref_key);
          const dupEv = rows.some((r) => r.user_id === payload.user_id && r.calendar_id === payload.calendar_id && r.event_id === payload.event_id);
          if (dupRef || dupEv) {
            return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
          }
        }
        rows.push({ id: `row-${rows.length + 1}`, created_at: new Date().toISOString(), used_at: null, ...payload });
        return { data: payload, error: null };
      }
      if (mode === 'upsert') {
        const keyCol = table === 'google_tokens' || table === 'google_calendar_connections' ? 'user_id' : 'id';
        const idx = rows.findIndex((r) => r[keyCol] === payload[keyCol]);
        if (idx >= 0) rows[idx] = { ...rows[idx], ...payload };
        else rows.push({ ...payload });
        return { data: payload, error: null };
      }
      if (mode === 'update') {
        const updated = [];
        for (const r of rows) {
          if (match(r)) {
            Object.assign(r, payload);
            updated.push({ ...r });
          }
        }
        return { data: returning ? updated : null, error: null };
      }
      if (mode === 'delete') {
        for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) rows.splice(i, 1);
        return { data: null, error: null };
      }
      return { data: rows.filter(match).map((r) => ({ ...r })), error: null };
    };
    const chain = {
      select() { if (mode === 'update') returning = true; return chain; },
      eq(c, v) { filters.push(['eq', c, v]); return chain; },
      is(c, v) { filters.push(['is', c, v]); return chain; },
      insert(p) { mode = 'insert'; payload = p; return Promise.resolve(exec()); },
      upsert(p) { mode = 'upsert'; payload = p; return Promise.resolve(exec()); },
      update(p) { mode = 'update'; payload = p; return chain; },
      delete() { mode = 'delete'; return chain; },
      maybeSingle() {
        const r = exec();
        return Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: null });
      },
      then(resolve, reject) { return Promise.resolve(exec()).then(resolve, reject); },
    };
    return chain;
  }
  return {
    auth: {
      async getUser(jwt) {
        return jwt === JWT_A ? { data: { user: USER_A }, error: null } : { data: { user: null }, error: { message: 'invalid' } };
      },
      admin: {
        async getUserById(id) {
          return id === USER_A.id ? { data: { user: USER_A }, error: null } : { data: { user: null }, error: { message: 'not found' } };
        },
      },
    },
    from(t) { return makeQuery(t); },
  };
}

function makeTables(withToken = true) {
  return {
    convites: [{ id: 'c1', email: USER_A.email, status: 'aprovado', flags: {} }],
    google_tokens: withToken ? [{
      user_id: USER_A.id,
      refresh_token: googleSeg.cifrarSegredoServidor('rt-ficticio-a', VALID_KEY_B64).valor,
      email: USER_A.email,
      calendar_id: CAL_DITO,
      token_encrypted: true,
      token_key_version: 2,
    }] : [],
    google_calendar_connections: [],
    google_oauth_states: [],
    google_event_links: [],
    tasks: [],
  };
}

const jsonResp = (status, data) => ({ ok: status >= 200 && status < 300, status, async json() { return data; } });

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

await test('Chave ausente/invalida bloqueia cifrarSegredoServidor, iniciar_oauth, callback e renovar_ou_verificar', async () => {
  assert.equal(googleSeg.chaveCifragemValida(''), false);
  assert.equal(googleSeg.chaveCifragemValida('chave-arbitraria-nao-base64-32bytes'), false);
  assert.equal(googleSeg.chaveCifragemValida(crypto.randomBytes(16).toString('base64')), false);
  assert.equal(googleSeg.chaveCifragemValida(VALID_KEY_B64), true);
  assert.equal(googleSeg.chaveCifragemValida(VALID_KEY_HEX), true);
  assert.throws(() => googleSeg.cifrarSegredoServidor('segredo', ''), /GOOGLE_ENCRYPTION_KEY_MISSING/);
  assert.throws(() => googleSeg.cifrarSegredoServidor('segredo', 'invalida'), /GOOGLE_ENCRYPTION_KEY_MISSING/);

  const tables = makeTables(true);
  const db = makeMockDb(tables);
  const r1 = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}`, origin: ORIGIN }, body: { acao: 'iniciar_oauth', origin: ORIGIN } },
    r1.res,
    { db, fetchFn: async () => jsonResp(200, {}), encryptionKey: '' }
  );
  assert.equal(r1.out.statusCode, 503);
  assert.equal(r1.out.body.code, 'GOOGLE_ENCRYPTION_KEY_MISSING');

  const r2 = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'renovar_ou_verificar' } },
    r2.res,
    { db, fetchFn: async () => jsonResp(200, {}), encryptionKey: 'curta' }
  );
  assert.equal(r2.out.body.code, 'GOOGLE_ENCRYPTION_KEY_MISSING');

  const { state, stateHash } = googleSeg.gerarStateOAuth();
  tables.google_oauth_states.push({
    state_hash: stateHash, user_id: USER_A.id, code_verifier: 'v', origin_retorno: ORIGIN,
    redirect_uri: `${ORIGIN}/api/google-token`, expires_at: new Date(Date.now() + 60000).toISOString(), used_at: null,
  });
  const r3 = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'GET', url: `/api/google-token?code=abc&state=${encodeURIComponent(state)}`, headers: {} },
    r3.res,
    { db, fetchFn: async () => jsonResp(200, {}), encryptionKey: '' }
  );
  assert.equal(r3.out.statusCode, 302);
  assert.ok(r3.out.headers.location.includes('google=config_erro'));
});

await test('status funciona mesmo sem chave de criptografia', async () => {
  const tables = makeTables(true);
  const db = makeMockDb(tables);
  const r = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'status' } },
    r.res,
    { db, fetchFn: async () => jsonResp(200, {}), encryptionKey: '' }
  );
  assert.equal(r.out.statusCode, 200);
  assert.equal(r.out.body.connected, true);
});

await test('Token novo sempre gravado em enc:v2 e token legado texto simples e recifrado na leitura', async () => {
  const enc = googleSeg.cifrarSegredoServidor('rt-novo', VALID_KEY_B64);
  assert.ok(enc.valor.startsWith('enc:v2:'));
  assert.equal(enc.versaoChave, 2);
  assert.equal(googleSeg.decifrarSegredoServidor(enc.valor, VALID_KEY_B64), 'rt-novo');

  // Legado enc:v1: continua legivel e marcado para recifrar
  const keyV1 = crypto.createHash('sha256').update(VALID_KEY_B64, 'utf8').digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyV1, iv);
  const e = Buffer.concat([c.update('rt-legado-v1', 'utf8'), c.final()]);
  const v1Str = `enc:v1:${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${e.toString('base64url')}`;
  assert.equal(googleSeg.decifrarSegredoServidor(v1Str, VALID_KEY_B64), 'rt-legado-v1');
  assert.equal(googleSeg.precisaRecifrarSegredo(v1Str), true);

  // Texto simples legado recifrado em enc:v2 na leitura
  const tables = makeTables(false);
  tables.google_tokens.push({ user_id: USER_A.id, refresh_token: 'rt-plain-legado', email: USER_A.email, calendar_id: CAL_DITO });
  const db = makeMockDb(tables);
  const r = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'renovar_ou_verificar' } },
    r.res,
    {
      db,
      encryptionKey: VALID_KEY_B64,
      fetchFn: async (url) => url.includes('oauth2.googleapis.com/token')
        ? jsonResp(200, { access_token: 'at-ok' })
        : jsonResp(200, { items: [{ id: CAL_DITO }] }),
    }
  );
  assert.equal(r.out.body.ok, true);
  assert.ok(tables.google_tokens[0].refresh_token.startsWith('enc:v2:'));
  assert.equal(tables.google_tokens[0].token_key_version, 2);
});

await test('gerarEventIdGoogle gera 26 chars base32hex compativeis com Google Calendar', async () => {
  for (let i = 0; i < 20; i++) {
    const id = googleSeg.gerarEventIdGoogle();
    assert.match(id, /^[0-9a-v]{26}$/);
  }
});

await test('Evento forjado (metadados privados validos SEM vinculo no servidor) e rejeitado e preservado (PATCH e DELETE)', async () => {
  const tables = makeTables(true);
  tables.tasks.push({
    id: 'task-legada-1', user_id: USER_A.id, title: 'Reuniao', due_date: '2026-12-22', due_time: '10:00',
    minutes: 30, done_at: null, gcal_event_id: 'ev-forjado-999',
  });
  const db = makeMockDb(tables);
  const userDb = makeMockDb(tables, USER_A.id);
  const metodosGoogle = [];
  const fetchFn = async (url, init = {}) => {
    if (url.includes('oauth2.googleapis.com/token')) return jsonResp(200, { access_token: 'at-ok' });
    metodosGoogle.push(init.method || 'GET');
    return jsonResp(200, {
      id: 'ev-forjado-999',
      extendedProperties: { private: { ditoApp: 'dito', ditoManaged: 'true', ditoTaskId: 'task-legada-1', ditoOwnerHash: googleSeg.hashProprietarioDito(USER_A.id) } },
    });
  };

  const rPatch = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'sincronizar_tarefa', taskId: 'task-legada-1' } },
    rPatch.res,
    { db, userDb, fetchFn, encryptionKey: VALID_KEY_B64 }
  );
  assert.equal(rPatch.out.statusCode, 403);
  assert.equal(rPatch.out.body.code, 'GOOGLE_EVENT_OWNERSHIP_UNPROVEN');

  const rDel = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'sincronizar_tarefa', taskId: 'task-legada-1', deleted: true, gcalEventId: 'ev-forjado-999' } },
    rDel.res,
    { db, userDb, fetchFn, encryptionKey: VALID_KEY_B64 }
  );
  assert.equal(rDel.out.statusCode, 403);
  assert.equal(rDel.out.body.code, 'GOOGLE_EVENT_OWNERSHIP_UNPROVEN');
  assert.equal(metodosGoogle.length, 0);
});

await test('Concorrencia: 2 sincronizacoes simultaneas geram exatamente 1 POST e a 2a recebe 409 SYNC_IN_PROGRESS', async () => {
  const tables = makeTables(true);
  tables.tasks.push({
    id: 'task-conc-1', user_id: USER_A.id, title: 'Focar', due_date: '2026-12-22', due_time: '14:00',
    minutes: 30, done_at: null, gcal_event_id: null,
  });
  const db = makeMockDb(tables);
  const userDb = makeMockDb(tables, USER_A.id);
  let postCount = 0;
  const fetchFn = async (url, init = {}) => {
    if (url.includes('oauth2.googleapis.com/token')) return jsonResp(200, { access_token: 'at-ok' });
    if (init.method === 'POST') {
      postCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      const b = JSON.parse(init.body);
      assert.match(b.id, /^[0-9a-v]{26}$/);
      return jsonResp(200, { id: b.id });
    }
    return jsonResp(200, {});
  };

  const r1 = makeRes();
  const r2 = makeRes();
  await Promise.all([
    googleToken.processarGoogleToken(
      { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'sincronizar_tarefa', taskId: 'task-conc-1' } },
      r1.res,
      { db, userDb, fetchFn, encryptionKey: VALID_KEY_B64 }
    ),
    googleToken.processarGoogleToken(
      { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'sincronizar_tarefa', taskId: 'task-conc-1' } },
      r2.res,
      { db, userDb, fetchFn, encryptionKey: VALID_KEY_B64 }
    ),
  ]);
  const statuses = [r1.out.statusCode, r2.out.statusCode].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(postCount, 1);
  assert.equal(tables.google_event_links.length, 1);
  assert.equal(tables.google_event_links[0].status, 'active');
});

await test('Adoção segura em HTTP 409 do Google quando reserva pendente antiga e retomada', async () => {
  const tables = makeTables(true);
  const eventId = googleSeg.gerarEventIdGoogle();
  tables.tasks.push({
    id: 'task-409', user_id: USER_A.id, title: 'Retomada', due_date: '2026-12-22', due_time: '15:00',
    minutes: 30, done_at: null, gcal_event_id: null,
  });
  tables.google_event_links.push({
    user_id: USER_A.id, kind: 'task', ref_key: 'task-409', calendar_id: CAL_DITO,
    event_id: eventId, status: 'pending', updated_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  });
  const db = makeMockDb(tables);
  const userDb = makeMockDb(tables, USER_A.id);
  const r = makeRes();
  await googleToken.processarGoogleToken(
    { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'sincronizar_tarefa', taskId: 'task-409' } },
    r.res,
    {
      db, userDb, encryptionKey: VALID_KEY_B64,
      fetchFn: async (url, init = {}) => {
        if (url.includes('oauth2.googleapis.com/token')) return jsonResp(200, { access_token: 'at-ok' });
        if (init.method === 'POST') return jsonResp(409, { error: { message: 'already exists' } });
        return jsonResp(200, {
          id: eventId,
          extendedProperties: { private: { ditoApp: 'dito', ditoManaged: 'true', ditoTaskId: 'task-409', ditoOwnerHash: googleSeg.hashProprietarioDito(USER_A.id) } },
        });
      },
    }
  );
  assert.equal(r.out.statusCode, 200);
  assert.equal(r.out.body.adopted, true);
  assert.equal(r.out.body.gcal_event_id, eventId);
  assert.equal(tables.google_event_links[0].status, 'active');
});

await test('Revogacao na desconexao retorna revokeStatus correto (revogado, ja_revogado, falhou, indisponivel) e sempre limpa banco local', async () => {
  const cenarios = [
    { nome: '200', key: VALID_KEY_B64, fn: async () => jsonResp(200, {}), esperado: 'revogado', ok: true },
    { nome: '400 invalid_token', key: VALID_KEY_B64, fn: async () => jsonResp(400, { error: 'invalid_token' }), esperado: 'ja_revogado', ok: true },
    { nome: '500', key: VALID_KEY_B64, fn: async () => jsonResp(500, {}), esperado: 'falhou', ok: false },
    { nome: 'rede', key: VALID_KEY_B64, fn: async () => { throw new Error('network'); }, esperado: 'falhou', ok: false },
    { nome: 'sem chave', key: '', fn: async () => jsonResp(200, {}), esperado: 'indisponivel', ok: false },
  ];
  for (const c of cenarios) {
    const tables = makeTables(true);
    tables.google_oauth_states.push({ state_hash: 'h1', user_id: USER_A.id });
    const db = makeMockDb(tables);
    const r = makeRes();
    await googleToken.processarGoogleToken(
      { method: 'POST', headers: { authorization: `Bearer ${JWT_A}` }, body: { acao: 'desconectar' } },
      r.res,
      { db, fetchFn: c.fn, encryptionKey: c.key }
    );
    assert.equal(r.out.statusCode, 200, c.nome);
    assert.equal(r.out.body.revokeStatus, c.esperado, c.nome);
    assert.equal(r.out.body.revokedAtGoogle, c.ok, c.nome);
    assert.equal(tables.google_tokens.length, 0, c.nome);
    assert.equal(tables.google_oauth_states.length, 0, c.nome);
    if (c.esperado === 'falhou') {
      assert.ok(String(r.out.body.aviso || '').includes('myaccount.google.com/permissions'));
    }
  }
});

await test('Migration 030 segue padrao de menor privilegio da 019', async () => {
  const sql = fs.readFileSync(path.join(REPO, 'supabase/030_google_event_links.sql'), 'utf8');
  assert.ok(sql.includes('create table if not exists public.google_event_links'));
  assert.ok(sql.includes('enable row level security'));
  assert.ok(sql.includes('revoke all on table public.google_event_links from public, anon, authenticated'));
  assert.ok(sql.includes('grant all on table public.google_event_links to service_role'));
});

console.log(`\nALL AG-03.5 TESTS PASSED (${passed}/${passed})`);
