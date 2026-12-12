import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import sharp from "sharp"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"
import { schoolDate } from "../shared/school-date"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

// Skills are observed with evidence and certificates are verified by someone
// other than the submitter; there are no marks anywhere in this module.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("skills and certificates", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), staff: randomUUID(), teacher: randomUUID(), other: randomUUID(), student: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const slotId = "30000000-0000-4000-8000-000000000001"
  const ieltsType = "52000000-0000-4000-8000-000000000001"
  const tokens: Record<string, string> = {}
  let image = ""

  async function call(name: keyof typeof ids, path: string, method = "GET", payload?: unknown) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json() }
  }

  const certificate = (overrides: Record<string, unknown> = {}) => ({
    id: randomUUID(), typeId: ieltsType, title: "IELTS Academic", result: "7.0", issuer: "British Council",
    credentialId: "", issuedOn: schoolDate(), expiresOn: "", imageData: image, ...overrides,
  })

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-skills-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash("TestPassword!2026", 4)
    const roles: Record<string, string> = { chief: "ADMIN", staff: "STAFF", teacher: "TEACHER", other: "TEACHER", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${roles[name] === "STUDENT" ? classId : null}, ${roles[name] === "STUDENT" ? "QA-01" : null},
          ${roles[name] === "STAFF" ? "Direktor" : null}, ${name === "chief"})`
      const token = randomUUID()
      tokens[name] = token
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(token)}, ${id}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${randomUUID()}, ${classId}, ${subjectId}, ${ids.teacher}, 1, ${slotId}, ${ids.chief})`
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#1f4e8c" } }).png().toBuffer()
    image = `data:image/png;base64,${png.toString("base64")}`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it('fixed: two subjects with same date and grade accepted',async()=>{
    const [type]=await sql`SELECT id FROM certificate_types WHERE code='NATIONAL_SUBJECT'`;
    const subjects=await sql`SELECT id,name FROM subjects WHERE is_active AND lower(name) NOT LIKE '%biolog%' AND lower(name) NOT LIKE '%matem%' ORDER BY name LIMIT 2`;
    for(const subject of subjects){
      const result=await call('chief','/certificates','POST',certificate({holderId:ids.student,typeId:type.id,subjectId:subject.id,title:'Audit '+subject.name,result:'A',issuedOn:'2026-01-10',imageData:''}));
      expect(result.status,JSON.stringify(result.body)).toBe(201);
    }
    const repeated=await call('chief','/certificates','POST',certificate({holderId:ids.student,typeId:type.id,subjectId:subjects[0].id,title:'Audit certificate',result:'A',issuedOn:'2026-02-10',imageData:''}));
    expect(repeated.status).toBe(409);
  });
  it('fixed: explicit manual IELTS award blocked',async()=>{
    const result=await call('chief','/league/achievements','POST',{requestId:randomUUID(),userId:ids.student,awardMode:'MANUAL',xp:60,title:'IELTS 7.0',details:'Certificate reward audit',achievementDate:schoolDate()});
    expect(result.status).toBe(400);expect(result.body.error.code).toBe('CERTIFICATE_VIA_REVIEW');
  });
  it('regression: screenshot BIO manual and biology certificate must not both award XP',async()=>{
    const manual=await call('chief','/league/achievements','POST',{requestId:randomUUID(),userId:ids.student,awardMode:'MANUAL',xp:75,title:'BIO',details:'BIO',achievementDate:schoolDate()});
    const [type]=await sql`SELECT id FROM certificate_types WHERE code='NATIONAL_SUBJECT'`;
    const [subject]=await sql`SELECT id FROM subjects WHERE lower(name) LIKE '%biolog%' LIMIT 1`;
    const cert=await call('chief','/certificates','POST',certificate({holderId:ids.student,typeId:type.id,subjectId:subject.id,title:'Biologiya',result:'A+',imageData:''}));
    console.log('BIO_REPRO',JSON.stringify({manual:manual.status,cert:cert.status,certXp:cert.body.xp}));
    expect(manual.status).toBe(400); expect(manual.body.error.code).toBe('CERTIFICATE_VIA_REVIEW'); expect(cert.status,JSON.stringify(cert.body)).toBe(201);
  });
  it('regression: screenshot matem manual and math certificate must not both award XP',async()=>{
    const [type]=await sql`SELECT id FROM certificate_types WHERE code='NATIONAL_SUBJECT'`;
    const [subject]=await sql`SELECT id FROM subjects WHERE lower(name) LIKE '%matem%' LIMIT 1`;
    const cert=await call('chief','/certificates','POST',certificate({holderId:ids.student,typeId:type.id,subjectId:subject.id,title:'Matematika',result:'C+',imageData:''}));
    const manual=await call('chief','/league/achievements','POST',{requestId:randomUUID(),userId:ids.student,awardMode:'MANUAL',xp:30,title:'matem',details:'matem',achievementDate:schoolDate()});
    console.log('MATEM_REPRO',JSON.stringify({manual:manual.status,cert:cert.status,certXp:cert.body.xp}));
    expect(manual.status).toBe(400); expect(manual.body.error.code).toBe('CERTIFICATE_VIA_REVIEW'); expect(cert.status,JSON.stringify(cert.body)).toBe(201);
  });
  it('regression: invalid-origin login should not perform password work',async()=>{
    const spy=vi.spyOn(bcrypt,'compare');
    try{
      const response=await handler(new Request('http://localhost:8001/api/auth/login',{method:'POST',headers:{origin:'https://untrusted.invalid','content-type':'application/json'},body:JSON.stringify({username:'admin',password:'TestPassword!2026'})}),{} as Context);
      expect(response.status).toBe(403);
      expect(spy).not.toHaveBeenCalled();
    }finally{spy.mockRestore()}
  });
  it('fixed: account-locked login does no password work',async()=>{
    await sql`INSERT INTO login_attempts (username,ip_address,succeeded) SELECT 'admin','127.0.0.1',false FROM generate_series(1,10)`;
    const spy=vi.spyOn(bcrypt,'compare');
    try{
      const response=await handler(new Request('http://localhost:8001/api/auth/login',{method:'POST',headers:{origin:'http://localhost:8001','content-type':'application/json'},body:JSON.stringify({username:'admin',password:'TestPassword!2026'})}),{} as Context);
      expect(response.status).toBe(429);expect(spy).not.toHaveBeenCalled();
    }finally{spy.mockRestore();await sql`DELETE FROM login_attempts WHERE username='admin'`}
  });
  it('regression: IP-locked login should not perform password work',async()=>{
    await sql`INSERT INTO login_attempts (username,ip_address,succeeded) SELECT 'missing-'||n,'127.0.0.8',false FROM generate_series(1,500) n`;
    const spy=vi.spyOn(bcrypt,'compare');
    try{
      const response=await handler(new Request('http://localhost:8001/api/auth/login',{method:'POST',headers:{origin:'http://localhost:8001','content-type':'application/json'},body:JSON.stringify({username:'admin',password:'TestPassword!2026'})}),{ip:'127.0.0.8'} as Context);
      expect(response.status).toBe(429);expect(spy).not.toHaveBeenCalled();
    }finally{spy.mockRestore();await sql`DELETE FROM login_attempts WHERE ip_address='127.0.0.8'`}
  });
  it('fixed: staff credential replay preserves response and password hashes',async()=>{
    const input={roles:['TEACHER','STAFF'],currentPassword:'TestPassword!2026',operationId:randomUUID()};
    const first=await call('chief','/users/staff-credentials','POST',input);
    expect(first.status,JSON.stringify(first.body)).toBe(200);
    const hashes=await sql`SELECT id,password_hash FROM users WHERE role IN ('TEACHER','STAFF') ORDER BY id`;
    const second=await call('chief','/users/staff-credentials','POST',input);
    expect(second.status,JSON.stringify(second.body)).toBe(200);expect(second.body).toEqual(first.body);
    expect(await sql`SELECT id,password_hash FROM users WHERE role IN ('TEACHER','STAFF') ORDER BY id`).toEqual(hashes);
  });
  it('fixed: class credential replay and password confirmation',async()=>{
    const input={currentPassword:'TestPassword!2026',operationId:randomUUID()};
    const denied=await call('chief',`/classes/${classId}/credentials`,'POST',{...input,currentPassword:'wrong'});
    expect(denied.status).toBe(403);
    const first=await call('chief',`/classes/${classId}/credentials`,'POST',input);
    expect(first.status,JSON.stringify(first.body)).toBe(200);
    const [before]=await sql`SELECT password_hash FROM users WHERE id=${ids.student}`;
    const second=await call('chief',`/classes/${classId}/credentials`,'POST',input);
    expect(second.body).toEqual(first.body);
    const [after]=await sql`SELECT password_hash FROM users WHERE id=${ids.student}`;
    expect(after.password_hash).toBe(before.password_hash);
  });
  it('manual rewards require a purpose and a stable event reference',async()=>{
    const result=await call('chief','/league/achievements','POST',{requestId:randomUUID(),userId:ids.student,awardMode:'MANUAL',xp:10,title:'School project',details:'Completed an independent project',achievementDate:schoolDate()});
    expect(result.status).toBe(400);expect(result.body.error.code).toBe('AWARD_PURPOSE_REQUIRED');
  });
  it('concurrent requests with different ids award an event only once',async()=>{
    const payload={userId:ids.student,awardMode:'MANUAL',rewardKind:'PROJECT',xp:10,title:'Independent project',details:'Completed an independent school project',achievementDate:schoolDate(),evidenceReference:'PROJECT-2026-001'};
    const results=await Promise.all([call('chief','/league/achievements','POST',{...payload,requestId:randomUUID()}),call('chief','/league/achievements','POST',{...payload,requestId:randomUUID(),title:'Different title for same event'})]);
    expect(results.map(r=>r.status).sort(),JSON.stringify(results)).toEqual([201,409]);
    const another=await call('chief','/league/achievements','POST',{...payload,requestId:randomUUID(),evidenceReference:'PROJECT-2026-002'});
    expect(another.status,JSON.stringify(another.body)).toBe(201);
  });
  it('changing grade does not create another active certificate for the same subject',async()=>{
    const [type]=await sql`SELECT id FROM certificate_types WHERE code='NATIONAL_SUBJECT'`;
    const [subject]=await sql`SELECT id FROM subjects WHERE lower(name) LIKE '%matem%' LIMIT 1`;
    const result=await call('chief','/certificates','POST',certificate({holderId:ids.student,typeId:type.id,subjectId:subject.id,title:'Matematika',result:'A',imageData:''}));
    expect(result.status).toBe(409);expect(result.body.error.code).toBe('CERTIFICATE_EXISTS');
  });
  it('expired operation refuses replay without resetting passwords',async()=>{
    const input={roles:['TEACHER'],currentPassword:'TestPassword!2026',operationId:randomUUID()};
    const first=await call('chief','/users/staff-credentials','POST',input);expect(first.status).toBe(200);
    const before=await sql`SELECT id,password_hash FROM users WHERE role='TEACHER' ORDER BY id`;
    await sql`UPDATE credential_batches SET expires_at=NOW()-INTERVAL '1 second' WHERE id=${input.operationId}`;
    const repeated=await call('chief','/users/staff-credentials','POST',input);
    expect(repeated.status).toBe(409);expect(repeated.body.error.code).toBe('OPERATION_EXPIRED');
    expect(await sql`SELECT id,password_hash FROM users WHERE role='TEACHER' ORDER BY id`).toEqual(before);
    const [saved]=await sql`SELECT payload FROM credential_batches WHERE id=${input.operationId}`;expect(saved.payload).toBeNull();
  });
  it('successful login compares a known password only once and clears its reservation',async()=>{
    const spy=vi.spyOn(bcrypt,'compare');
    try{
      const response=await handler(new Request('http://localhost:8001/api/auth/login',{method:'POST',headers:{origin:'http://localhost:8001','content-type':'application/json'},body:JSON.stringify({username:'admin',password:'TestPassword!2026'})}),{ip:'127.0.0.9'} as Context);
      expect(response.status).toBe(200);expect(spy).toHaveBeenCalledTimes(1);
      const [row]=await sql`SELECT succeeded FROM login_attempts WHERE ip_address='127.0.0.9' ORDER BY attempted_at DESC LIMIT 1`;expect(row.succeeded).toBe(true);
    }finally{spy.mockRestore()}
  });
  it('Zakovat placements all award 30 XP',async()=>{
    const rows=await sql`SELECT xp FROM xp_rules WHERE code IN ('ZAKOVAT_1','ZAKOVAT_2','ZAKOVAT_3')`;
    expect(rows.length).toBe(3);expect(rows.every(row=>row.xp===30)).toBe(true);
  });
});

