import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import express from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'workshop-students-test-secret-at-least-32-characters';
const { studentsRouter } = await import('../src/modules/workshopManagement/workshopManagement.routes.js');
const { WorkshopRegistration } = await import('../src/modules/workshop/workshop.model.js');
const { signMasterAdminToken, signStudentToken } = await import('../src/lib/jwt.js');
let database, server, base, student;
const identity = { sub: 'test-admin', email: 'admin@example.com', name: 'Admin' };
const token = signMasterAdminToken(identity);

before(async () => {
  database = await MongoMemoryServer.create();
  await mongoose.connect(database.getUri());
  const app = express();
  app.use(express.json());
  app.use('/students', studentsRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/students`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await database?.stop();
});
beforeEach(async () => {
  await WorkshopRegistration.deleteMany({});
  student = await WorkshopRegistration.create({
    registrationId: 'GST-W-000001', fullName: 'Test Student', mobile: '9876543210',
    email: 'student@example.com', collegeName: 'Old College', universityId: new mongoose.Types.ObjectId(),
    course: 'BCA', semesterYear: '1st Semester', codingExperience: 'Beginner',
  });
});
async function patch(body, auth = token, id = student.id) {
  return fetch(`${base}/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify(body),
  });
}

test('saves all editable details, normalizes contacts and preserves registration identity', async () => {
  const response = await patch({
    fullName: ' Updated Student ', email: 'UPDATED@EXAMPLE.COM', mobile: '+91 9876543211',
    collegeName: 'New College', course: 'MCA', semesterYear: '2nd Semester',
    whatsappNumber: '+91 9876543212', codingExperience: 'Advanced',
    githubProfile: 'https://github.com/example', linkedinProfile: 'https://linkedin.com/in/example',
    referralCode: ' college ', status: 'Approved', registrationId: 'CHANGED', createdAt: '2000-01-01',
  });
  assert.equal(response.status, 200);
  const saved = await WorkshopRegistration.findById(student.id).lean();
  assert.equal(saved.fullName, 'Updated Student');
  assert.equal(saved.email, 'updated@example.com');
  assert.equal(saved.mobile, '9876543211');
  assert.equal(saved.course, 'MCA');
  assert.equal(saved.semesterYear, '2nd Semester');
  assert.equal(saved.referralCode, 'COLLEGE');
  assert.equal(saved.status, 'Approved');
  assert.equal(saved.universityId, null);
  assert.equal(saved.registrationId, student.registrationId);
  assert.equal(saved.createdAt.getTime(), student.createdAt.getTime());
});

test('rejects invalid fields without changing the student', async () => {
  for (const body of [
    { course: 'Invalid' }, { semesterYear: '' }, { fullName: '  ' }, { email: 'invalid' },
    { mobile: '123' }, { status: 'Invalid' }, { codingExperience: 'Invalid' },
    { githubProfile: 'javascript:alert(1)' }, { whatsappNumber: '123' }, { fullName: {} },
  ]) {
    assert.equal((await patch(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await WorkshopRegistration.findById(student.id)).fullName, 'Test Student');
});

test('partial edits preserve college association and optional profile details', async () => {
  assert.equal((await patch({ semesterYear: 'Final Year' })).status, 200);
  const saved = await WorkshopRegistration.findById(student.id);
  assert.equal(String(saved.universityId), String(student.universityId));
  assert.equal(saved.codingExperience, 'Beginner');
});

test('prevents duplicate email/mobile combinations', async () => {
  await WorkshopRegistration.create({
    registrationId: 'GST-W-000002', fullName: 'Other Student', mobile: '9876543212',
    email: 'other@example.com', collegeName: 'College', course: 'BCA', semesterYear: '1st Year',
  });
  assert.equal((await patch({ email: 'other@example.com', mobile: '9876543212' })).status, 409);
});

test('only master admins can edit; missing and malformed IDs return 404', async () => {
  assert.equal((await patch({ course: 'MCA' }, '')).status, 401);
  assert.equal((await patch({ course: 'MCA' }, signStudentToken(identity))).status, 401);
  assert.equal((await patch({}, token, 'invalid')).status, 404);
  assert.equal((await patch({}, token, String(new mongoose.Types.ObjectId()))).status, 404);
});
