const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const config = require("../src/config");

const temporaryDirectory = fs.mkdtemp(
  path.join(os.tmpdir(), "everyones-art-stage9-"),
);
let app;
let storage;
let server;
let baseUrl;
let owner;

function createClient() {
  let cookie = "";
  return async (route, options = {}) => {
    const headers = { ...options.headers };
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(`${baseUrl}${route}`, { ...options, headers });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    return response;
  };
}

async function postJson(client, route, body) {
  return client(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  const root = await temporaryDirectory;
  config.dataDirectory = path.join(root, "data");
  config.usersFile = path.join(config.dataDirectory, "users.json");
  config.uploadsDirectory = path.join(root, "uploads");
  app = require("../src/app");
  storage = require("../src/storage");
  await storage.ensureStorage();
  await storage.saveUsers([]);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  owner = createClient();
  const signup = await postJson(owner, "/api/auth/signup", {
    username: "stage9_owner",
    password: "pass1234",
    passwordConfirm: "pass1234",
  });
  assert.equal(signup.status, 201);
  const login = await postJson(owner, "/api/auth/login", {
    username: "stage9_owner",
    password: "pass1234",
  });
  assert.equal(login.status, 200);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await fs.rm(await temporaryDirectory, { recursive: true, force: true });
});

test("gallery deletion removes related community records and cover", async () => {
  const pngSignature = Buffer.from("iVBORw0KGgo=", "base64");
  const image = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(image);
  image.writeUInt32BE(13, 8);
  image.write("IHDR", 12, "ascii");
  image.writeUInt32BE(512, 16);
  image.writeUInt32BE(512, 20);
  const artworkResponse = await postJson(owner, "/api/me/artworks", {
    title: "유지 작품",
    description: "전시 공간 삭제 후에도 유지",
    imageData: `data:image/png;base64,${image.toString("base64")}`,
  });
  assert.equal(artworkResponse.status, 201);
  const { artwork } = await artworkResponse.json();
  const created = await postJson(owner, "/api/me/galleries", {
    name: "삭제 연쇄 검증",
    description: "stage 9",
    coverData: `data:image/png;base64,${pngSignature.toString("base64")}`,
  });
  assert.equal(created.status, 201);
  const { gallery } = await created.json();
  const userId = (await (await owner("/api/auth/me")).json()).user.id;
  const galleryDirectory = path.join(
    config.dataDirectory,
    "users",
    userId,
    "galleries",
    gallery.id,
  );
  const coverPath = path.join(
    config.uploadsDirectory,
    "galleries",
    userId,
    `${gallery.id}.png`,
  );
  const blocksResponse = await owner(
    `/api/me/galleries/${gallery.id}/editor`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        blocks: [
          {
            x: 0,
            y: 0,
            z: 0,
            designId: null,
            frame: { artworkId: artwork.id },
          },
        ],
      }),
    },
  );
  assert.equal(blocksResponse.status, 200);

  const like = await owner(`/api/galleries/${gallery.id}/like`, {
    method: "PUT",
  });
  assert.equal(like.status, 200);
  const guestbook = await postJson(
    owner,
    `/api/galleries/${gallery.id}/guestbook`,
    { content: "삭제 대상 방명록" },
  );
  assert.equal(guestbook.status, 201);
  await fs.access(coverPath);
  await fs.access(path.join(galleryDirectory, "likes.json"));
  await fs.access(path.join(galleryDirectory, "guestbook.json"));

  const removed = await owner(`/api/me/galleries/${gallery.id}`, {
    method: "DELETE",
  });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { ok: true });
  await assert.rejects(fs.access(coverPath), { code: "ENOENT" });
  await assert.rejects(fs.access(galleryDirectory), { code: "ENOENT" });
  assert.equal((await storage.readGalleries(userId)).length, 0);
  assert.equal((await storage.readArtworks(userId)).length, 1);
  await fs.access(
    path.join(
      config.uploadsDirectory,
      "artworks",
      userId,
      `${artwork.id}.png`,
    ),
  );
});

test("startup cleanup removes orphan uploads without deleting referenced files", async () => {
  const users = await storage.readUsers();
  const userId = users[0].id;
  const artworkId = "a_retained";
  await storage.saveArtworks(userId, [
    { id: artworkId, title: "유지 작품", createdAt: new Date().toISOString() },
  ]);
  const artworkDirectory = path.join(
    config.uploadsDirectory,
    "artworks",
    userId,
  );
  await fs.mkdir(artworkDirectory, { recursive: true });
  const retainedImage = path.join(artworkDirectory, `${artworkId}.png`);
  const orphanImage = path.join(artworkDirectory, "a_orphan.png");
  await fs.writeFile(retainedImage, "retained");
  await fs.writeFile(orphanImage, "orphan");
  const orphanUserDirectory = path.join(
    config.uploadsDirectory,
    "designs",
    "u_removed-user",
  );
  await fs.mkdir(orphanUserDirectory, { recursive: true });
  await fs.writeFile(path.join(orphanUserDirectory, "orphan.png"), "orphan");

  const removedCount = await storage.cleanupOrphanedFiles();
  assert.ok(removedCount >= 2);
  await fs.access(retainedImage);
  await assert.rejects(fs.access(orphanImage), { code: "ENOENT" });
  await assert.rejects(fs.access(orphanUserDirectory), { code: "ENOENT" });
});

test("API errors use JSON responses with the correct client status", async () => {
  const missing = await owner("/api/not-a-route");
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), {
    error: {
      code: "NOT_FOUND",
      message: "요청한 API를 찾을 수 없습니다.",
    },
  });

  const malformed = await owner("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), {
    error: {
      code: "INVALID_JSON",
      message: "요청 본문 JSON 형식이 올바르지 않습니다.",
    },
  });

  const oversized = await owner("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: `{"value":"${"x".repeat(8 * 1024 * 1024)}"}`,
  });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error.code, "PAYLOAD_TOO_LARGE");

  const unsupportedEncoding = await owner("/api/auth/signup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Encoding": "compress",
    },
    body: '{"username":"test"}',
  });
  assert.equal(unsupportedEncoding.status, 415);
  assert.equal(
    (await unsupportedEncoding.json()).error.code,
    "UNSUPPORTED_ENCODING",
  );
});
