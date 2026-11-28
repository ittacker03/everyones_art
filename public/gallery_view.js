const query = new URLSearchParams(window.location.search);
const galleryId = query.get("galleryId");
const canvas = document.querySelector("#gallery-canvas");
const context = canvas.getContext("2d");
const center = { x: 480, y: 120 };
const tileWidth = 22;
const tileHeight = 11;
const blockHeight = 34;
const designImages = new Map();
const artworkImages = new Map();

function point(x, y, z = 0) {
  return {
    x: center.x + (x - y) * tileWidth,
    y: center.y + (x + y) * tileHeight - z * blockHeight,
  };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener("error", reject, { once: true });
    image.src = url;
  });
}

function drawFace(image, points, flipX = false, sourceSize = 32) {
  if (!image) return;
  const base = flipX ? points[1] : points[0];
  const horizontalEnd = flipX ? points[0] : points[1];
  const verticalEnd = flipX ? points[2] : points[3];
  const u = {
    x: (horizontalEnd.x - base.x) / sourceSize,
    y: (horizontalEnd.y - base.y) / sourceSize,
  };
  const v = {
    x: (verticalEnd.x - base.x) / sourceSize,
    y: (verticalEnd.y - base.y) / sourceSize,
  };
  context.save();
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.clip();
  context.setTransform(u.x, u.y, v.x, v.y, base.x, base.y);
  context.drawImage(image, 0, 0, sourceSize, sourceSize);
  context.restore();
}

function facePoints(block) {
  const top = [
    point(block.x, block.y, block.z + 1),
    point(block.x + 1, block.y, block.z + 1),
    point(block.x + 1, block.y + 1, block.z + 1),
    point(block.x, block.y + 1, block.z + 1),
  ];
  const bottom = top.map((item) => ({ x: item.x, y: item.y + blockHeight }));
  return { top, bottom };
}

function drawFrame(block) {
  const front = [
    point(block.x, block.y + 1, block.z + 1),
    point(block.x + 1, block.y + 1, block.z + 1),
    point(block.x + 1, block.y + 1, block.z),
    point(block.x, block.y + 1, block.z),
  ];
  const inset = 0.1;
  const hx = (front[1].x - front[0].x) * inset;
  const hy = (front[1].y - front[0].y) * inset;
  const vx = (front[3].x - front[0].x) * inset;
  const vy = (front[3].y - front[0].y) * inset;
  const frame = [
    { x: front[0].x + hx + vx, y: front[0].y + hy + vy },
    { x: front[1].x - hx + vx, y: front[1].y - hy + vy },
    { x: front[2].x - hx - vx, y: front[2].y - hy - vy },
    { x: front[3].x + hx - vx, y: front[3].y + hy - vy },
  ];
  const artwork = artworkImages.get(block.frame?.artworkId);
  if (artwork) drawFace(artwork, frame, false, 512);
  context.strokeStyle = "#f2c14e";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(frame[0].x, frame[0].y);
  frame.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.stroke();
  context.lineWidth = 1;
}

function drawBlock(block) {
  const { top, bottom } = facePoints(block);
  const design = designImages.get(block.designId);
  context.fillStyle = "#aaa5ae";
  context.beginPath();
  context.moveTo(top[0].x, top[0].y);
  top.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.fill();
  drawFace(design?.top, top);
  context.fillStyle = "#8d8992";
  context.beginPath();
  [top[3], top[2], bottom[2], bottom[3]].forEach((item, index) =>
    index ? context.lineTo(item.x, item.y) : context.moveTo(item.x, item.y),
  );
  context.closePath();
  context.fill();
  drawFace(design?.front, [top[3], top[2], bottom[2], bottom[3]]);
  context.fillStyle = "#77737c";
  context.beginPath();
  [top[1], top[2], bottom[2], bottom[1]].forEach((item, index) =>
    index ? context.lineTo(item.x, item.y) : context.moveTo(item.x, item.y),
  );
  context.closePath();
  context.fill();
  drawFace(design?.side, [top[1], top[2], bottom[2], bottom[1]], true);
  context.strokeStyle = "#cfc8d6";
  context.lineWidth = 1;
  [top, [top[3], top[2], bottom[2], bottom[3]], [top[1], top[2], bottom[2], bottom[1]]]
    .forEach((face) => {
      context.beginPath();
      context.moveTo(face[0].x, face[0].y);
      face.slice(1).forEach((item) => context.lineTo(item.x, item.y));
      context.closePath();
      context.stroke();
    });
  if (block.frame) drawFrame(block);
}

async function renderGallery(gallery, designs, artworks) {
  await Promise.all(
    designs.map(async (design) => {
      const images = await Promise.all(
        ["front", "side", "top"].map((face) => loadImage(design.imageUrls[face])),
      );
      designImages.set(design.id, {
        front: images[0],
        side: images[1],
        top: images[2],
      });
    }),
  );
  await Promise.all(
    artworks.map(async (artwork) => {
      artworkImages.set(artwork.id, await loadImage(artwork.imageUrl));
    }),
  );
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  [...gallery.blocks]
    .sort((left, right) => left.z - right.z || left.x + left.y - right.x - right.y)
    .forEach(drawBlock);
}

async function initialize() {
  if (!galleryId) throw new Error("전시 공간을 찾을 수 없습니다.");
  const response = await fetch(`/api/galleries/${encodeURIComponent(galleryId)}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "전시 공간을 불러오지 못했습니다.");
  document.querySelector("#gallery-title").textContent = result.gallery.name;
  document.querySelector("#gallery-description").textContent =
    result.gallery.description || "전시 공간 소개가 없습니다.";
  document.querySelector("#gallery-owner").textContent = result.owner.username;
  document.querySelector("#gallery-owner").href =
    `/gallery-user?username=${encodeURIComponent(result.owner.username)}`;
  document.querySelector("#owner-galleries-link").href =
    `/gallery-user?username=${encodeURIComponent(result.owner.username)}`;
  document.querySelector("#like-count").textContent = result.likeCount;
  await renderGallery(result.gallery, result.designs, result.artworks);
}

initialize().catch((error) => {
  document.querySelector("#view-error").textContent = error.message;
});
