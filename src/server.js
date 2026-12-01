const app = require("./app");
const { port } = require("./config");
const { ensureStorage, cleanupOrphanedFiles } = require("./storage");

ensureStorage()
  .then(async () => {
    const removedFiles = await cleanupOrphanedFiles();
    if (removedFiles > 0) {
      console.log(`고아 데이터 ${removedFiles}개를 정리했습니다.`);
    }
    app.listen(port, () => {
      console.log(
        `모두의 아트 서버가 http://localhost:${port} 에서 실행 중입니다.`,
      );
    });
  })
  .catch((error) => {
    console.error("저장소를 초기화하지 못했습니다.", error);
    process.exitCode = 1;
  });
