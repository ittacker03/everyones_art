const query = new URLSearchParams(window.location.search);
const galleryId = query.get("galleryId");
const initialPage = Number(query.get("guestbookPage") || 1);
let guestbookPage = Number.isInteger(initialPage) && initialPage > 0 ? initialPage : 1;
let guestbookTotalPages = 1;
let currentUser = null;
let likedByMe = false;
let currentGallery = null;
let artworks = [];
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

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const result = await response.json();
  if (response.status === 401) {
    window.location.href = "/sign-in";
    throw new Error("로그인이 필요합니다.");
  }
  if (!response.ok) {
    throw new Error(result.error?.message || "요청을 처리하지 못했습니다.");
  }
  return result;
}

function updateLikeButton(count) {
  document.querySelector("#like-count").textContent = count;
  const button = document.querySelector("#like-button");
  button.setAttribute("aria-pressed", String(likedByMe));
  button.textContent = likedByMe ? "♥ 좋아요 취소" : "♡ 좋아요";
  button.classList.toggle("liked", likedByMe);
}

function updateGuestbookPageUrl() {
  const url = new URL(window.location.href);
  if (guestbookPage === 1) {
    url.searchParams.delete("guestbookPage");
  } else {
    url.searchParams.set("guestbookPage", guestbookPage);
  }
  window.history.replaceState(null, "", url);
}

function updateCharacterCount(textarea, counter) {
  counter.textContent = `${textarea.value.length} / 100자`;
}

function makeGuestbookEditor(entry, contentElement) {
  const form = document.createElement("form");
  form.className = "guestbook-inline-editor";
  const textarea = document.createElement("textarea");
  textarea.maxLength = 100;
  textarea.required = true;
  textarea.value = entry.content;
  const count = document.createElement("small");
  updateCharacterCount(textarea, count);
  textarea.addEventListener("input", () => updateCharacterCount(textarea, count));
  const actions = document.createElement("div");
  actions.className = "guestbook-form-actions";
  const saveButton = document.createElement("button");
  saveButton.type = "submit";
  saveButton.textContent = "수정 완료";
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = "취소";
  cancelButton.addEventListener("click", () => loadGuestbook(guestbookPage));
  actions.append(saveButton, cancelButton);
  form.append(textarea, count, actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    saveButton.disabled = true;
    try {
      await requestJson(
        `/api/galleries/${encodeURIComponent(galleryId)}/guestbook/${encodeURIComponent(entry.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ content: textarea.value }),
        },
      );
      window.location.reload();
    } catch (error) {
      document.querySelector("#guestbook-error").textContent = error.message;
      saveButton.disabled = false;
    }
  });
  contentElement.replaceWith(form);
}

function renderGuestbookEntries(entries) {
  const list = document.querySelector("#guestbook-list");
  list.replaceChildren();
  if (entries.length === 0) {
    list.textContent = "아직 방명록이 없습니다";
    return;
  }

  entries.forEach((entry) => {
    const article = document.createElement("article");
    article.className = "guestbook-entry";
    const author = document.createElement("p");
    author.className = "guestbook-entry-author";
    author.textContent =
      `${entry.authorUsername} · ${new Date(entry.createdAt).toLocaleDateString("ko-KR")}`;
    const content = document.createElement("p");
    content.className = "guestbook-entry-content";
    content.textContent = entry.content;
    article.append(author, content);
    if (entry.canEdit) {
      const actions = document.createElement("div");
      actions.className = "guestbook-entry-actions";
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.textContent = "수정";
      editButton.addEventListener("click", () =>
        makeGuestbookEditor(entry, content),
      );
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "삭제";
      deleteButton.addEventListener("click", async () => {
        if (!window.confirm("방명록을 삭제할까요?")) return;
        deleteButton.disabled = true;
        try {
          const result = await requestJson(
            `/api/galleries/${encodeURIComponent(galleryId)}/guestbook/${encodeURIComponent(entry.id)}`,
            { method: "DELETE" },
          );
          guestbookPage = Math.min(guestbookPage, result.totalPages);
          updateGuestbookPageUrl();
          window.location.reload();
        } catch (error) {
          document.querySelector("#guestbook-error").textContent = error.message;
          deleteButton.disabled = false;
        }
      });
      actions.append(editButton, deleteButton);
      article.appendChild(actions);
    }
    list.appendChild(article);
  });
}

function renderGuestbookPagination(page, totalPages) {
  const previous = document.querySelector("#guestbook-previous");
  const next = document.querySelector("#guestbook-next");
  const numbers = document.querySelector("#guestbook-page-numbers");
  previous.disabled = page <= 1;
  next.disabled = page >= totalPages;
  numbers.replaceChildren();
  const visiblePages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((number) => number >= 1 && number <= totalPages)
    .sort((left, right) => left - right);
  let priorPage = 0;
  visiblePages.forEach((number) => {
    if (number - priorPage > 1) {
      const ellipsis = document.createElement("span");
      ellipsis.textContent = "...";
      numbers.appendChild(ellipsis);
    }
    const pageButton = document.createElement("button");
    pageButton.type = "button";
    pageButton.textContent = number;
    pageButton.setAttribute("aria-label", `${number}페이지`);
    if (number === page) {
      pageButton.className = "current-page";
      pageButton.setAttribute("aria-current", "page");
    }
    pageButton.addEventListener("click", () => changeGuestbookPage(number));
    numbers.appendChild(pageButton);
    priorPage = number;
  });
}

async function loadGuestbook(page = guestbookPage) {
  const error = document.querySelector("#guestbook-error");
  error.textContent = "";
  const result = await requestJson(
    `/api/galleries/${encodeURIComponent(galleryId)}/guestbook?page=${page}`,
  );
  guestbookPage = result.pagination.page;
  guestbookTotalPages = result.pagination.totalPages;
  updateGuestbookPageUrl();
  renderGuestbookEntries(result.entries);
  renderGuestbookPagination(guestbookPage, guestbookTotalPages);
}

async function changeGuestbookPage(page) {
  if (page < 1 || page > guestbookTotalPages || page === guestbookPage) return;
  try {
    await loadGuestbook(page);
    document.querySelector("#guestbook-section").scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  } catch (error) {
    document.querySelector("#guestbook-error").textContent = error.message;
  }
}

function initializeGuestbookForm() {
  const form = document.querySelector("#guestbook-form");
  const textarea = document.querySelector("#guestbook-content");
  const count = document.querySelector("#guestbook-character-count");
  const openButton = document.querySelector("#guestbook-open");
  const cancelButton = document.querySelector("#guestbook-cancel");
  textarea.addEventListener("input", () => updateCharacterCount(textarea, count));
  openButton.addEventListener("click", () => {
    if (!currentUser) {
      window.location.href = "/sign-in";
      return;
    }
    form.hidden = false;
    openButton.hidden = true;
    textarea.focus();
  });
  cancelButton.addEventListener("click", () => {
    form.reset();
    updateCharacterCount(textarea, count);
    form.hidden = true;
    openButton.hidden = false;
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      await requestJson(
        `/api/galleries/${encodeURIComponent(galleryId)}/guestbook`,
        {
          method: "POST",
          body: JSON.stringify({ content: textarea.value }),
        },
      );
      form.reset();
      updateCharacterCount(textarea, count);
      form.hidden = true;
      openButton.hidden = false;
      await loadGuestbook(guestbookPage);
    } catch (error) {
      document.querySelector("#guestbook-error").textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });
  document.querySelector("#guestbook-previous").addEventListener("click", () =>
    changeGuestbookPage(guestbookPage - 1),
  );
  document.querySelector("#guestbook-next").addEventListener("click", () =>
    changeGuestbookPage(guestbookPage + 1),
  );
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
  const frame = framePoints(block);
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

function framePoints(block) {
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
  return [
    { x: front[0].x + hx + vx, y: front[0].y + hy + vy },
    { x: front[1].x - hx + vx, y: front[1].y - hy + vy },
    { x: front[2].x - hx - vx, y: front[2].y - hy - vy },
    { x: front[3].x + hx - vx, y: front[3].y + hy - vy },
  ];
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

function pointInPolygon(pointToCheck, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const intersects =
      a.y > pointToCheck.y !== b.y > pointToCheck.y &&
      pointToCheck.x < ((b.x - a.x) * (pointToCheck.y - a.y)) / (b.y - a.y) + a.x;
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
  if (!currentGallery || !Array.isArray(currentGallery.blocks)) return;
  const bounds = canvas.getBoundingClientRect();
  const pointClicked = {
    x: ((event.clientX - bounds.left) / bounds.width) * canvas.width,
    y: ((event.clientY - bounds.top) / bounds.height) * canvas.height,
  };
  const visibleBlocks = [...currentGallery.blocks]
    .sort((left, right) => left.z - right.z || left.x + left.y - right.x - right.y)
    .reverse();
  const hit = visibleBlocks.find((block) => {
    const { top, bottom } = facePoints(block);
    const polygons = [
      top,
      [top[3], top[2], bottom[2], bottom[3]],
      [top[1], top[2], bottom[2], bottom[1]],
    ];
    return polygons.some((polygon) => pointInPolygon(pointClicked, polygon));
  });
  if (hit?.frame?.artworkId && pointInPolygon(pointClicked, framePoints(hit))) {
    openArtworkView(hit.frame.artworkId);
  }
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
  drawFloor();
  [...gallery.blocks]
    .sort((left, right) => left.z - right.z || left.x + left.y - right.x - right.y)
    .forEach(drawBlock);
}

async function initialize() {
  if (!galleryId) throw new Error("전시 공간을 찾을 수 없습니다.");
  const [result, authResult] = await Promise.all([
    requestJson(`/api/galleries/${encodeURIComponent(galleryId)}`),
    requestJson("/api/auth/me"),
  ]);
  currentUser = authResult.user;
  document.querySelector("#gallery-title").textContent = result.gallery.name;
  document.querySelector("#gallery-description").textContent =
    result.gallery.description || "전시 공간 소개가 없습니다.";
  document.querySelector("#gallery-owner").textContent = result.owner.username;
  document.querySelector("#gallery-owner").href =
    `/gallery-user?username=${encodeURIComponent(result.owner.username)}`;
  likedByMe = result.likedByMe;
  updateLikeButton(result.likeCount);
  document.querySelector("#like-button").addEventListener("click", async () => {
    if (!currentUser) {
      window.location.href = "/sign-in";
      return;
    }
    const button = document.querySelector("#like-button");
    button.disabled = true;
    try {
      const response = await requestJson(
        `/api/galleries/${encodeURIComponent(galleryId)}/like`,
        { method: likedByMe ? "DELETE" : "PUT" },
      );
      likedByMe = response.likedByMe;
      updateLikeButton(response.likeCount);
    } catch (error) {
      document.querySelector("#like-error").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  initializeGuestbookForm();
  currentGallery = result.gallery;
  artworks = result.artworks;
  await renderGallery(result.gallery, result.designs, result.artworks);
  await loadGuestbook();
}

initialize().catch((error) => {
  document.querySelector("#view-error").textContent = error.message;
});

canvas.addEventListener("click", handleCanvasClick);
document.querySelector("#artwork-view-close").addEventListener("click", () => {
  document.querySelector("#artwork-view-dialog").close();
});
document.querySelector("#artwork-view-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
