import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { compare } from 'bcryptjs';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import { User } from './../src/users/schemas/user.schema.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  const userModel = {
    exists:
      vi.fn<(filter: { email: string }) => Promise<{ _id: string } | null>>(),
    create: vi.fn<
      (user: { name: string; email: string; passwordHash: string }) => Promise<{
        id: string;
        name: string;
        email: string;
        passwordHash: string;
      }>
    >(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    userModel.exists.mockResolvedValue(null);
    userModel.create.mockImplementation(async (user) => ({
      ...user,
      id: 'user-id',
    }));

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getConnectionToken())
      .useValue({ close: async () => undefined })
      .overrideProvider(getModelToken(User.name))
      .useValue(userModel)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .expect(200)
      .expect('Hello World!');
  });

  it('registers a user with a hashed password and omits it from the response', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({
        name: ' Ada Lovelace ',
        email: 'ADA@example.com',
        password: 'correct horse battery staple',
      })
      .expect(201);

    expect(response.body).toEqual({
      id: 'user-id',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    });

    const savedUser = userModel.create.mock.calls[0]?.[0];
    expect(savedUser).toBeDefined();
    if (!savedUser) {
      throw new Error('User was not saved');
    }
    expect(
      await compare('correct horse battery staple', savedUser.passwordHash),
    ).toBe(true);
  });

  it('rejects invalid registration bodies', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({
        name: 'Ada',
        email: 'not-an-email',
        password: 'short',
        role: 'admin',
      })
      .expect(400);

    expect(userModel.create).not.toHaveBeenCalled();
  });

  it('rejects an email that already exists', async () => {
    userModel.exists.mockResolvedValue({ _id: 'existing-user' });

    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({
        name: 'Ada',
        email: 'ada@example.com',
        password: 'correct horse battery staple',
      })
      .expect(409);

    expect(userModel.create).not.toHaveBeenCalled();
  });

  it('maps duplicate-key races to a conflict response', async () => {
    userModel.create.mockRejectedValue(
      Object.assign(new Error('duplicate email'), { code: 11000 }),
    );

    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({
        name: 'Ada',
        email: 'ada@example.com',
        password: 'correct horse battery staple',
      })
      .expect(409);
  });

  afterEach(async () => {
    await app.close();
  });
});
