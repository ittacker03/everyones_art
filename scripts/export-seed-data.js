const fs = require("node:fs/promises");
const path = require("node:path");
const { dataDirectory, usersFile, uploadsDirectory } = require("../src/config");

const rootDirectory = path.join(__dirname, "..");
const seedDirectory = path.join(rootDirectory, "seed-data");

async function copyTree(source, destination) {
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
      await copyTree(sourcePath, destinationPath);
    } else {
      await fs.copyFile(sourcePath, destinationPath);
    }
  }
}

async function main() {
  const parsed = JSON.parse(await fs.readFile(usersFile, "utf8"));
  if (!parsed || !Array.isArray(parsed.users)) {
    throw new Error("사용자 저장 파일 형식이 올바르지 않습니다.");
  }

  await fs.rm(seedDirectory, { recursive: true, force: true });
  const seedDataDirectory = path.join(seedDirectory, "store");
  const seedUploadsDirectory = path.join(seedDirectory, "media");
  await fs.mkdir(path.join(seedDataDirectory, "users"), { recursive: true });

  const users = parsed.users.map((user) => {
    if (!/^u_[A-Za-z0-9_-]+$/.test(user.id)) {
      throw new Error("사용자 ID 형식이 올바르지 않습니다.");
    }
    return {
      id: user.id,
      username: user.username,
      usernameKey: user.usernameKey,
      passwordHash: null,
      createdAt: user.createdAt,
    };
  });
  await fs.writeFile(
    path.join(seedDataDirectory, "users.json"),
    `${JSON.stringify({ schemaVersion: 1, users }, null, 2)}\n`,
    "utf8",
  );

  for (const user of users) {
    await copyTree(
      path.join(dataDirectory, "users", user.id),
      path.join(seedDataDirectory, "users", user.id),
    );
    for (const category of ["artworks", "designs", "galleries"]) {
      await copyTree(
        path.join(uploadsDirectory, category, user.id),
        path.join(seedUploadsDirectory, category, user.id),
      );
    }
  }

  console.log(
    `Seed data exported for ${users.length} user(s). Password hashes were omitted.`,
  );
}

main().catch((error) => {
  console.error("Seed data export failed.", error);
  process.exitCode = 1;
});
