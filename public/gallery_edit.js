const params = new URLSearchParams(window.location.search);
const galleryId = params.get("galleryId");
const canvas = document.querySelector("#isometric-canvas");
const context = canvas.getContext("2d");
const modeLabels = {
  "block-install": "블록 설치",
  "block-remove": "블록 제거",
  "frame-install": "액자 설치",
  "frame-remove": "액자 제거",
};
const center = { x: 480, y: 120 };
const tileWidth = 22;
const tileHeight = 11;
const blockHeight = 34;
let gallery;
let artworks = [];
let designs = [];
const designImages = new Map();
const artworkImages = new Map();
let mode = "block-install";
let layer = 0;
let selected = { x: 9, y: 10 };
let selectedDesignId = null;
let selectedArtworkId = null;
let dirty = false;
let saving = false;
let overview = false;

function point(x, y, z = 0) {
  return {
    x: center.x + (x - y) * tileWidth,
    y: center.y + (x + y) * tileHeight - z * blockHeight,
  };
}

function blockAt(x, y, z) {
  return gallery.blocks.find((block) => block.x === x && block.y === y && block.z === z);
}

function setStatus(message = "", isError = false) {
  const status = document.querySelector("#save-status");
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function updateControlStatus() {
  const selected = document.activeElement === canvas;
  const operable = selected && !overview;
  const status = document.querySelector("#canvas-control-status");
  status.dataset.operable = String(operable);
  if (!selected) {
    status.textContent = "화면 선택 안 됨 · 방향키/Enter 조작 불가능";
  } else if (overview) {
    status.textContent = "전체 보기 중 · 화면 조작 불가능";
  } else {
    status.textContent = "화면 선택됨 · 방향키/Enter 조작 가능";
  }
}

function focusCanvas() {
  canvas.focus();
  updateControlStatus();
}

function render() {
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawFloor();
  if (!overview) drawGrid();
  [...gallery.blocks]
    .sort((left, right) => left.z - right.z || left.x + left.y - right.x - right.y)
    .forEach(drawBlock);
  if (!overview) drawSelection();
  document.querySelector("#mode-status").textContent = overview ? "전체 뷰" : modeLabels[mode];
  document.querySelector("#position-status").textContent =
    `(${selected.x}, ${selected.y}, ${layer + 1}층)`;
  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.disabled = overview;
    button.classList.toggle("active", !overview && button.dataset.mode === mode);
  });
  document.querySelectorAll("[data-layer]").forEach((button) => {
    button.disabled = overview;
    button.classList.toggle("active", !overview && Number(button.dataset.layer) === layer);
  });
  const overviewButton = document.querySelector("#overview-button");
  overviewButton.classList.toggle("active", overview);
  overviewButton.setAttribute("aria-pressed", String(overview));
  overviewButton.textContent = overview ? "편집" : "전체 뷰";
  document.querySelectorAll(".canvas-controls button").forEach((button) => {
    button.disabled = overview;
  });
  updateControlStatus();
}

function drawFloor() {
  context.lineWidth = 1;
  for (let x = 0; x < 20; x += 1) {
    for (let y = 0; y < 20; y += 1) {
      const tile = [
        point(x, y),
        point(x + 1, y),
        point(x + 1, y + 1),
        point(x, y + 1),
      ];
      context.beginPath();
      context.moveTo(tile[0].x, tile[0].y);
      tile.slice(1).forEach((item) => context.lineTo(item.x, item.y));
      context.closePath();
      context.fillStyle = "#aaa5ae";
      context.fill();
      context.strokeStyle = "#cfc8d6";
      context.stroke();
    }
  }
}

function diamond(x, y, z, fill, stroke = "#cfc8d6") {
  const top = [
    point(x, y, z + 1),
    point(x + 1, y, z + 1),
    point(x + 1, y + 1, z + 1),
    point(x, y + 1, z + 1),
  ];
  context.beginPath();
  context.moveTo(top[0].x, top[0].y);
  top.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = stroke;
  context.stroke();
  return top;
}

function drawDesignFace(image, points, flipX = false) {
  if (!image) return;
  const base = flipX ? points[1] : points[0];
  const horizontalEnd = flipX ? points[0] : points[1];
  const verticalEnd = flipX ? points[2] : points[3];
  const scale = 32;
  const u = {
    x: (horizontalEnd.x - base.x) / scale,
    y: (horizontalEnd.y - base.y) / scale,
  };
  const v = {
    x: (verticalEnd.x - base.x) / scale,
    y: (verticalEnd.y - base.y) / scale,
  };
  context.save();
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.clip();
  context.setTransform(u.x, u.y, v.x, v.y, base.x, base.y);
  context.drawImage(image, 0, 0, scale, scale);
  context.restore();
}

function drawGrid() {
  context.lineWidth = 1;
  for (let x = 0; x <= 20; x += 1) {
    const from = point(x, 0, layer);
    const to = point(x, 20, layer);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.strokeStyle = "#d6cec1";
    context.stroke();
  }
  for (let y = 0; y <= 20; y += 1) {
    const from = point(0, y, layer);
    const to = point(20, y, layer);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.strokeStyle = "#d6cec1";
    context.stroke();
  }
}

function drawBlock(block) {
  context.globalAlpha = overview || block.z === layer ? 1 : 0.35;
  const top = diamond(block.x, block.y, block.z + 0.01, "#aaa5ae");
  const bottom = top.map((item) => ({ x: item.x, y: item.y + blockHeight }));
  const images = designImages.get(block.designId);
  drawDesignFace(images?.top, top);
  context.beginPath();
  context.moveTo(top[3].x, top[3].y);
  context.lineTo(top[2].x, top[2].y);
  context.lineTo(bottom[2].x, bottom[2].y);
  context.lineTo(bottom[3].x, bottom[3].y);
  context.closePath();
  context.fillStyle = "#8d8992";
  context.fill();
  context.stroke();
  drawDesignFace(images?.front, [top[3], top[2], bottom[2], bottom[3]]);

  context.beginPath();
  context.moveTo(top[1].x, top[1].y);
  context.lineTo(top[2].x, top[2].y);
  context.lineTo(bottom[2].x, bottom[2].y);
  context.lineTo(bottom[1].x, bottom[1].y);
  context.closePath();
  context.fillStyle = "#77737c";
  context.fill();
  context.stroke();
  drawDesignFace(images?.side, [top[1], top[2], bottom[2], bottom[1]], true);
  if (block.frame) drawFrame(block);
  context.globalAlpha = 1;
}

function drawFrame(block) {
  const front = [
    point(block.x, block.y + 1, block.z + 1),
    point(block.x + 1, block.y + 1, block.z + 1),
    point(block.x + 1, block.y + 1, block.z),
    point(block.x, block.y + 1, block.z),
  ];
  const frame = insetFace(front, 0.1);
  const image = block.frame.artworkId
    ? artworkImages.get(block.frame.artworkId)
    : null;
  if (image) drawFaceImage(image, frame);
  context.strokeStyle = "#f2c14e";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(frame[0].x, frame[0].y);
  frame.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.stroke();
  context.lineWidth = 1;
}

function insetFace(points, amount) {
  const start = points[0];
  const end = points[2];
  const horizontal = {
    x: (points[1].x - start.x) * amount,
    y: (points[1].y - start.y) * amount,
  };
  const vertical = {
    x: (points[3].x - start.x) * amount,
    y: (points[3].y - start.y) * amount,
  };
  return [
    {
      x: start.x + horizontal.x + vertical.x,
      y: start.y + horizontal.y + vertical.y,
    },
    {
      x: points[1].x - horizontal.x + vertical.x,
      y: points[1].y - horizontal.y + vertical.y,
    },
    {
      x: end.x - horizontal.x - vertical.x,
      y: end.y - horizontal.y - vertical.y,
    },
    {
      x: points[3].x + horizontal.x - vertical.x,
      y: points[3].y + horizontal.y - vertical.y,
    },
  ];
}

function drawFaceImage(image, points) {
  const base = points[0];
  const width = 512;
  const u = {
    x: (points[1].x - base.x) / width,
    y: (points[1].y - base.y) / width,
  };
  const v = {
    x: (points[3].x - base.x) / width,
    y: (points[3].y - base.y) / width,
  };
  context.save();
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.clip();
  context.setTransform(u.x, u.y, v.x, v.y, base.x, base.y);
  context.drawImage(image, 0, 0, width, width);
  context.restore();
}

function pointInPolygon(pointToCheck, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const intersects =
      a.y > pointToCheck.y !== b.y > pointToCheck.y &&
      pointToCheck.x <
        ((b.x - a.x) * (pointToCheck.y - a.y)) / (b.y - a.y) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function openArtworkView(artworkId) {
  const artwork = artworks.find((item) => item.id === artworkId);
  if (!artwork) return;
  document.querySelector("#artwork-view-title").textContent = artwork.title;
  document.querySelector("#artwork-view-image").src = artwork.imageUrl;
  document.querySelector("#artwork-view-image").alt = artwork.title;
  document.querySelector("#artwork-view-description").textContent =
    artwork.description || "";
  document.querySelector("#artwork-view-dialog").showModal();
}

function handleCanvasClick(event) {
  const bounds = canvas.getBoundingClientRect();
  const pointClicked = {
    x: ((event.clientX - bounds.left) / bounds.width) * canvas.width,
    y: ((event.clientY - bounds.top) / bounds.height) * canvas.height,
  };
  const visibleBlocks = [...gallery.blocks]
    .sort((left, right) => left.z - right.z || left.x + left.y - right.x - right.y)
    .reverse();
  const hit = visibleBlocks.find((block) => {
    const top = [
      point(block.x, block.y, block.z + 1),
      point(block.x + 1, block.y, block.z + 1),
      point(block.x + 1, block.y + 1, block.z + 1),
      point(block.x, block.y + 1, block.z + 1),
    ];
    const bottom = top.map((item) => ({ x: item.x, y: item.y + blockHeight }));
    const polygons = [
      top,
      [top[3], top[2], bottom[2], bottom[3]],
      [top[1], top[2], bottom[2], bottom[1]],
    ];
    return polygons.some((polygon) => pointInPolygon(pointClicked, polygon));
  });
  if (!hit) return;
  selected = { x: hit.x, y: hit.y };
  if (hit.frame?.artworkId) openArtworkView(hit.frame.artworkId);
  render();
}

function drawSelection() {
  const selectedTop = [
    point(selected.x, selected.y, layer + 1.03),
    point(selected.x + 1, selected.y, layer + 1.03),
    point(selected.x + 1, selected.y + 1, layer + 1.03),
    point(selected.x, selected.y + 1, layer + 1.03),
  ];
  const selectedBottom = selectedTop.map((item) => ({
    x: item.x,
    y: item.y + blockHeight,
  }));
  const selectionColor =
    mode === "block-install"
      ? "#2e9d55"
      : mode === "block-remove" || mode === "frame-remove"
        ? "#c33b4b"
        : "#b77d54";

  context.globalAlpha = 1;
  context.strokeStyle = selectionColor;
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.lineCap = "round";

  context.beginPath();
  context.moveTo(selectedTop[0].x, selectedTop[0].y);
  selectedTop.slice(1).forEach((item) => context.lineTo(item.x, item.y));
  context.closePath();
  context.stroke();

  [
    [3, 2],
    [1, 2],
  ].forEach(([topStart, topEnd]) => {
    context.beginPath();
    context.moveTo(selectedTop[topStart].x, selectedTop[topStart].y);
    context.lineTo(selectedTop[topEnd].x, selectedTop[topEnd].y);
    context.lineTo(selectedBottom[topEnd].x, selectedBottom[topEnd].y);
    context.lineTo(selectedBottom[topStart].x, selectedBottom[topStart].y);
    context.closePath();
    context.stroke();
  });

  context.lineWidth = 1;
  context.lineJoin = "miter";
  context.lineCap = "butt";
}

function setDirty() {
  dirty = true;
  setStatus("");
}

function moveSelection(direction) {
  if (overview) return;
  const next = { ...selected };
  // direction should be 'w' 'a' 's' 'd' or 'up' 'right' 'down' 'left'
  if (direction === "up") next.x -= 1;
  if (direction === "right") next.y -= 1;
  if (direction === "down") next.x += 1;
  if (direction === "left") next.y += 1;
  if (next.x < 0 || next.x >= 20 || next.y < 0 || next.y >= 20) return;
  selected = next;
  setStatus("");
  render();
}

function selectMode(nextMode) {
  mode = nextMode;
  render();
  focusCanvas();
}

function applyAction() {
  if (overview) return;
  const block = blockAt(selected.x, selected.y, layer);
  if (mode === "block-install") {
    if (block) return;
    gallery.blocks.push({
      id: `b_local_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      x: selected.x,
      y: selected.y,
      z: layer,
      designId: selectedDesignId,
      frame: null,
    });
    setDirty();
  } else if (mode === "block-remove") {
    if (!block) return;
    gallery.blocks = gallery.blocks.filter((item) => item !== block);
    setDirty();
  } else if (mode === "frame-install") {
    if (!block || !selectedArtworkId) return;
    if (block.frame?.artworkId) return;
    block.frame = block.frame || {};
    block.frame.artworkId = selectedArtworkId;
    selectedArtworkId = null;
    document.querySelectorAll("[data-artwork-id]").forEach((item) => {
      item.classList.remove("active");
    });
    mode = "block-install";
    setDirty();
  } else if (mode === "frame-remove") {
    if (!block?.frame) {
      setStatus("제거할 액자가 없습니다.", true);
      return;
    }
    block.frame = null;
    setDirty();
  }
  render();
}

async function save() {
  if (saving || !dirty) return true;
  saving = true;
  const button = document.querySelector("#save-button");
  button.disabled = true;
  document.querySelector("#retry-button").hidden = true;
  setStatus("저장 중...");
  try {
    const response = await fetch(`/api/me/galleries/${galleryId}/editor`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blocks: gallery.blocks }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || "저장하지 못했습니다.");
    gallery = result.gallery;
    dirty = false;
    setStatus("저장 완료");
    window.setTimeout(() => {
      if (!dirty) setStatus("");
    }, 3000);
    return true;
  } catch (error) {
    setStatus(error.message, true);
    document.querySelector("#retry-button").hidden = false;
    return false;
  } finally {
    saving = false;
    button.disabled = false;
  }
}

function leave() {
  if (!dirty) {
    window.location.href = "/";
    return;
  }
  const dialog = document.querySelector("#leave-dialog");
  dialog.showModal();
}

async function handleLeaveChoice(event) {
  const choice = event.target.returnValue;
  if (choice === "save") {
    event.preventDefault();
    if (await save()) window.location.href = "/";
  } else if (choice === "discard") {
    window.location.href = "/";
  }
}

function renderArtworkList() {
  const list = document.querySelector("#editor-artwork-list");
  list.replaceChildren();
  artworks.forEach((artwork) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "artwork-selection";
    item.dataset.artworkId = artwork.id;
    item.innerHTML = `<img src="${artwork.imageUrl}" alt=""><span></span>`;
    item.querySelector("span").textContent = artwork.title;
    item.addEventListener("click", () => {
      selectedArtworkId = selectedArtworkId === artwork.id ? null : artwork.id;
      list.querySelectorAll("button").forEach((button) => button.classList.remove("active"));
      if (selectedArtworkId) item.classList.add("active");
      focusCanvas();
    });
    list.appendChild(item);
  });
}

function renderDesignList() {
  const list = document.querySelector("#design-list");
  list.replaceChildren();
  const defaultButton = document.querySelector("[data-design-id]");
  defaultButton.addEventListener("click", () => {
    selectedDesignId = null;
    document.querySelectorAll("[data-design-id]").forEach((button) =>
      button.classList.remove("active"),
    );
    defaultButton.classList.add("active");
    focusCanvas();
  });
  designs.forEach((design) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "selection-card";
    button.dataset.designId = design.id;
    button.innerHTML = `<span class="design-swatch"></span><span></span>`;
    button.querySelector(".design-swatch").style.backgroundImage =
      `url("${design.imageUrls.front}")`;
    button.querySelector(".design-swatch").style.backgroundSize = "cover";
    button.querySelector("span:last-child").textContent = design.name;
    button.addEventListener("click", () => {
      selectedDesignId = design.id;
      document.querySelectorAll("[data-design-id]").forEach((item) =>
        item.classList.remove("active"),
      );
      button.classList.add("active");
      focusCanvas();
    });
    list.appendChild(button);
  });
}

async function initialize() {
  if (!galleryId) throw new Error("전시 공간을 찾을 수 없습니다.");
  const response = await fetch(`/api/me/galleries/${galleryId}/editor`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "편집기를 불러오지 못했습니다.");
  gallery = result.gallery;
  gallery.blocks = Array.isArray(gallery.blocks) ? gallery.blocks : [];
  artworks = result.artworks;
  designs = Array.isArray(result.designs) ? result.designs : [];
  await Promise.all(
    artworks.map(async (artwork) => {
      const image = new Image();
      image.src = artwork.imageUrl;
      await new Promise((resolve, reject) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", reject, { once: true });
      });
      artworkImages.set(artwork.id, image);
    }),
  );
  await Promise.all(
    designs.flatMap((design) =>
      ["front", "side", "top"].map(async (face) => {
        const image = new Image();
        image.src = design.imageUrls[face];
        await new Promise((resolve, reject) => {
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", reject, { once: true });
        });
        if (!designImages.has(design.id)) designImages.set(design.id, {});
        designImages.get(design.id)[face] = image;
      }),
    ),
  );
  document.querySelector("#gallery-title").textContent = `${gallery.name} 꾸미기`;
  renderArtworkList();
  renderDesignList();
  render();
}

document.querySelectorAll("[data-mode]").forEach((button) => {
  button.addEventListener("click", () => selectMode(button.dataset.mode));
});
document.querySelectorAll("[data-layer]").forEach((button) => {
  button.addEventListener("click", () => {
    layer = Number(button.dataset.layer);
    render();
    focusCanvas();
  });
});
document.querySelector("#overview-button").addEventListener("click", () => {
  overview = !overview;
  render();
});
document.addEventListener("focusin", updateControlStatus);
document.addEventListener("focusout", () => window.setTimeout(updateControlStatus, 0));
canvas.addEventListener("pointerdown", focusCanvas);
document.querySelectorAll("[data-direction]").forEach((button) => {
  button.addEventListener("click", () => {
    focusCanvas();
    moveSelection(button.dataset.direction);
  });
});
document.querySelector("#canvas-action-button").addEventListener("click", () => {
  focusCanvas();
  applyAction();
});
canvas.addEventListener("click", handleCanvasClick);
document.querySelector("#artwork-view-close").addEventListener("click", () => {
  document.querySelector("#artwork-view-dialog").close();
});
document.querySelector("#artwork-view-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
document.querySelector("#isometric-canvas").addEventListener("keydown", (event) => {
  const directions = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
  if (directions[event.key]) {
    event.preventDefault();
    moveSelection(directions[event.key]);
  } else if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    applyAction();
  }
});
document.querySelector("#save-button").addEventListener("click", save);
document.querySelector("#retry-button").addEventListener("click", save);
document.querySelector("#cancel-button").addEventListener("click", leave);
document.querySelector("#back-link").addEventListener("click", (event) => {
  if (!dirty) return;
  event.preventDefault();
  leave();
});
document.querySelector("#leave-dialog").addEventListener("close", handleLeaveChoice);
window.addEventListener("beforeunload", (event) => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});

initialize().catch((error) => {
  document.querySelector("#page-error").textContent = error.message;
});
