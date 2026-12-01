const fs = require("node:fs/promises");
const { constants: fsConstants } = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { dataDirectory, usersFile, uploadsDirectory } = require("./config");
const seedDirectory = path.join(__dirname, "..", "seed-data");

let writeQueue = Promise.resolve();
const mutationQueues = new Map();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);
      resolve(`${salt}:${derivedKey.toString("hex")}`);
    });
  });
}

function isStorageId(value, prefix) {
  return (
    typeof value === "string" &&
    new RegExp(`^${prefix}_[A-Za-z0-9-]+$`).test(value)
  );
}

async function readDirectory(directory) {
  try {
    return await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function removeOrphanedFiles(directory, allowedNames, pattern) {
  let removed = 0;
  for (const entry of await readDirectory(directory)) {
    if (
      entry.isFile() &&
      pattern.test(entry.name) &&
      !allowedNames.has(entry.name)
    ) {
      await fs.unlink(path.join(directory, entry.name));
      removed += 1;
    }
  }
  return removed;
}

async function removeTemporaryFiles(directory) {
  let removed = 0;
  for (const entry of await readDirectory(directory)) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      removed += await removeTemporaryFiles(entryPath);
    } else if (entry.isFile() && /\.tmp$/.test(entry.name)) {
      await fs.unlink(entryPath);
      removed += 1;
    }
  }
  return removed;
}

async function cleanUserUploadFiles(user, galleries, artworks, designs) {
  let removed = 0;
  const artworkIds = new Set(
    artworks.filter((item) => isStorageId(item.id, "a")).map((item) => item.id),
  );
  const designIds = new Set(
    designs.filter((item) => isStorageId(item.id, "d")).map((item) => item.id),
  );
  const galleryIds = new Set(
    galleries
      .filter((item) => isStorageId(item.id, "g"))
      .map((item) => item.id),
  );

  removed += await removeOrphanedFiles(
    path.join(uploadsDirectory, "artworks", user.id),
    new Set([...artworkIds].map((id) => `${id}.png`)),
    /^a_[A-Za-z0-9-]+\.png$/,
  );

  const designsDirectory = path.join(uploadsDirectory, "designs", user.id);
  for (const entry of await readDirectory(designsDirectory)) {
    if (!entry.isDirectory() || !isStorageId(entry.name, "d")) continue;
    if (!designIds.has(entry.name)) {
      await fs.rm(path.join(designsDirectory, entry.name), {
        recursive: true,
        force: true,
      });
      removed += 1;
      continue;
    }
    removed += await removeOrphanedFiles(
      path.join(designsDirectory, entry.name),
      new Set(["front.png", "side.png", "top.png"]),
      /^[A-Za-z0-9_-]+\.png$/,
    );
  }

  const allowedCovers = new Set();
  for (const gallery of galleries) {
    if (!isStorageId(gallery.id, "g")) continue;
    if (gallery.coverExtension === "png" || gallery.coverExtension === "jpg") {
      allowedCovers.add(`${gallery.id}.${gallery.coverExtension}`);
    }
  }
  removed += await removeOrphanedFiles(
    path.join(uploadsDirectory, "galleries", user.id),
    allowedCovers,
    /^g_[A-Za-z0-9-]+\.(png|jpg)$/,
  );

  const galleryDataDirectory = path.join(
    dataDirectory,
    "users",
    user.id,
    "galleries",
  );
  for (const entry of await readDirectory(galleryDataDirectory)) {
    if (!entry.isDirectory() || !isStorageId(entry.name, "g")) continue;
    const galleryDirectory = path.join(galleryDataDirectory, entry.name);
    if (!galleryIds.has(entry.name)) {
      await fs.rm(galleryDirectory, { recursive: true, force: true });
      removed += 1;
      continue;
    }
    for (const file of await readDirectory(galleryDirectory)) {
      if (
        file.isFile() &&
        !["guestbook.json", "likes.json"].includes(file.name)
      ) {
        await fs.unlink(path.join(galleryDirectory, file.name));
        removed += 1;
      }
    }
  }
  return removed;
}

async function cleanupOrphanedFiles() {
  const contents = await fs.readFile(usersFile, "utf8");
  const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
  if (!parsed || !Array.isArray(parsed.users)) {
    throw new Error("사용자 저장 파일 형식이 올바르지 않습니다.");
  }
  const users = parsed.users.filter((user) => isStorageId(user.id, "u"));
  const userIds = new Set(users.map((user) => user.id));
  let removed = await removeTemporaryFiles(dataDirectory);
  for (const entry of await readDirectory(path.join(dataDirectory, "users"))) {
    if (
      entry.isDirectory() &&
      isStorageId(entry.name, "u") &&
      !userIds.has(entry.name)
    ) {
      await fs.rm(path.join(dataDirectory, "users", entry.name), {
        recursive: true,
        force: true,
      });
      removed += 1;
    }
  }
  for (const category of ["artworks", "designs", "galleries"]) {
    const categoryDirectory = path.join(uploadsDirectory, category);
    for (const entry of await readDirectory(categoryDirectory)) {
      if (
        entry.isDirectory() &&
        isStorageId(entry.name, "u") &&
        !userIds.has(entry.name)
      ) {
        await fs.rm(path.join(categoryDirectory, entry.name), {
          recursive: true,
          force: true,
        });
        removed += 1;
      }
    }
  }
  for (const user of users) {
    const [galleries, artworks, designs] = await Promise.all([
      readGalleries(user.id),
      readArtworks(user.id),
      readDesigns(user.id),
    ]);
    removed += await cleanUserUploadFiles(user, galleries, artworks, designs);
  }
  return removed;
}

async function deleteGalleryCommunity(userId, galleryId) {
  if (!isStorageId(userId, "u") || !isStorageId(galleryId, "g")) {
    throw new Error("전시 공간 저장 경로 ID가 올바르지 않습니다.");
  }
  await fs.rm(
    path.join(dataDirectory, "users", userId, "galleries", galleryId),
    { recursive: true, force: true },
  );
}

async function copyDirectoryContents(source, destination) {
  let entries;
  try {
    entries = await fs.readdir(source, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  await fs.mkdir(destination, { recursive: true });
  for (const entry of entries) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      await copyDirectoryContents(sourcePath, destinationPath);
      continue;
    }
    try {
      await fs.copyFile(sourcePath, destinationPath, fsConstants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
}

async function ensureStorage() {
  await fs.mkdir(dataDirectory, { recursive: true });
  let hasUsersFile = true;
  try {
    await fs.access(usersFile);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    hasUsersFile = false;
  }
  if (!hasUsersFile) {
    await copyDirectoryContents(
      path.join(seedDirectory, "store", "users"),
      path.join(dataDirectory, "users"),
    );
    await copyDirectoryContents(
      path.join(seedDirectory, "media"),
      uploadsDirectory,
    );
    try {
      await fs.copyFile(
        path.join(seedDirectory, "store", "users.json"),
        usersFile,
        fsConstants.COPYFILE_EXCL,
      );
    } catch (error) {
      if (error.code !== "EEXIST" && error.code !== "ENOENT") throw error;
    }
    try {
      await fs.access(usersFile);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await writeJson(usersFile, { schemaVersion: 1, users: [] });
    }
  }
  await configureSeedPassword();
}

async function configureSeedPassword() {
  const passwordMap = process.env.SEED_DEMO_PASSWORDS;
  if (passwordMap === undefined || passwordMap === "") return;
  let passwords;
  try {
    passwords = JSON.parse(passwordMap);
  } catch {
    throw new Error("SEED_DEMO_PASSWORDS는 ID별 비밀번호 JSON이어야 합니다.");
  }
  if (
    !passwords ||
    Array.isArray(passwords) ||
    typeof passwords !== "object"
  ) {
    throw new Error("SEED_DEMO_PASSWORDS는 ID별 비밀번호 JSON이어야 합니다.");
  }
  const contents = await fs.readFile(usersFile, "utf8");
  const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
  if (!parsed || !Array.isArray(parsed.users)) {
    throw new Error("사용자 저장 파일 형식이 올바르지 않습니다.");
  }
  let updated = false;
  for (const user of parsed.users) {
    if (user.passwordHash !== null || !Object.hasOwn(passwords, user.username)) {
      continue;
    }
    const password = passwords[user.username];
    if (typeof password !== "string" || password.length < 4) {
      throw new Error(
        `SEED_DEMO_PASSWORDS의 ${user.username} 비밀번호는 4자 이상이어야 합니다.`,
      );
    }
    user.passwordHash = await hashPassword(password);
    updated = true;
  }
  if (updated) await writeJson(usersFile, parsed);
}

async function readUsers() {
  await ensureStorage();
  const contents = await fs.readFile(usersFile, "utf8");
  const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
  if (!parsed || !Array.isArray(parsed.users)) {
    throw new Error("사용자 저장 파일 형식이 올바르지 않습니다.");
  }
  return parsed.users;
}

function writeJson(file, value) {
  const temporaryFile = `${file}.${process.pid}.tmp`;
  const write = writeQueue.catch(() => {}).then(async () => {
    await fs.writeFile(
      temporaryFile,
      `${JSON.stringify(value, null, 2)}\n`,
      "utf8",
    );
    await fs.rename(temporaryFile, file);
  });
  writeQueue = write;
  return write;
}

async function saveUsers(users) {
  await writeJson(usersFile, { schemaVersion: 1, users });
}

function userArtworksFile(userId) {
  return path.join(dataDirectory, "users", userId, "artworks.json");
}

function userGalleriesFile(userId) {
  return path.join(dataDirectory, "users", userId, "galleries.json");
}

function userDesignsFile(userId) {
  return path.join(dataDirectory, "users", userId, "designs.json");
}

function galleryCommunityFile(userId, galleryId, name) {
  return path.join(
    dataDirectory,
    "users",
    userId,
    "galleries",
    galleryId,
    `${name}.json`,
  );
}

async function readArrayFile(file, property, label) {
  try {
    const contents = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
    if (!parsed || !Array.isArray(parsed[property])) {
      throw new Error(`${label} 저장 파일 형식이 올바르지 않습니다.`);
    }
    return parsed[property];
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function mutateArrayFile(file, property, label, update) {
  const previous = mutationQueues.get(file) || Promise.resolve();
  const mutation = previous.catch(() => {}).then(async () => {
    const values = await readArrayFile(file, property, label);
    const result = await update(values);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeJson(file, { schemaVersion: 1, [property]: values });
    return result;
  });
  mutationQueues.set(file, mutation);
  try {
    return await mutation;
  } finally {
    if (mutationQueues.get(file) === mutation) mutationQueues.delete(file);
  }
}

function readGalleryLikes(userId, galleryId) {
  return readArrayFile(
    galleryCommunityFile(userId, galleryId, "likes"),
    "userIds",
    "좋아요",
  );
}

function updateGalleryLikes(userId, galleryId, update) {
  return mutateArrayFile(
    galleryCommunityFile(userId, galleryId, "likes"),
    "userIds",
    "좋아요",
    update,
  );
}

function readGuestbook(userId, galleryId) {
  return readArrayFile(
    galleryCommunityFile(userId, galleryId, "guestbook"),
    "entries",
    "방명록",
  );
}

function updateGuestbook(userId, galleryId, update) {
  return mutateArrayFile(
    galleryCommunityFile(userId, galleryId, "guestbook"),
    "entries",
    "방명록",
    update,
  );
}

async function readArtworks(userId) {
  const file = userArtworksFile(userId);
  try {
    const contents = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
    if (!parsed || !Array.isArray(parsed.artworks)) {
      throw new Error("작품 저장 파일 형식이 올바르지 않습니다.");
    }
    return parsed.artworks;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function saveArtworks(userId, artworks) {
  const file = userArtworksFile(userId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJson(file, { schemaVersion: 1, artworks });
}

async function readGalleries(userId) {
  const file = userGalleriesFile(userId);
  try {
    const contents = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
    if (!parsed || !Array.isArray(parsed.galleries)) {
      throw new Error("전시 공간 저장 파일 형식이 올바르지 않습니다.");
    }
    return parsed.galleries;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function readAllGalleries() {
  const users = await readUsers();
  const galleriesByUser = await Promise.all(
    users.map(async (user) => ({
      user,
      galleries: await readGalleries(user.id),
    })),
  );
  return galleriesByUser.flatMap(({ user, galleries }) =>
    galleries.map((gallery) => ({ gallery, user })),
  );
}

async function saveGalleries(userId, galleries) {
  const file = userGalleriesFile(userId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJson(file, { schemaVersion: 1, galleries });
}

async function readDesigns(userId) {
  const file = userDesignsFile(userId);
  try {
    const contents = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(contents.replace(/^\uFEFF/, ""));
    if (!parsed || !Array.isArray(parsed.designs)) {
      throw new Error("블록 디자인 저장 파일 형식이 올바르지 않습니다.");
    }
    return parsed.designs;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function saveDesigns(userId, designs) {
  const file = userDesignsFile(userId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJson(file, { schemaVersion: 1, designs });
}

module.exports = {
  ensureStorage,
  cleanupOrphanedFiles,
  deleteGalleryCommunity,
  readUsers,
  saveUsers,
  readArtworks,
  saveArtworks,
  readGalleries,
  readAllGalleries,
  saveGalleries,
  readGalleryLikes,
  updateGalleryLikes,
  readGuestbook,
  updateGuestbook,
  readDesigns,
  saveDesigns,
  userArtworksFile,
  userGalleriesFile,
  userDesignsFile,
};
