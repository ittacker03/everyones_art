const cards = document.querySelector("#gallery-cards");
const errorMessage = document.querySelector("#browse-error");
const params = new URLSearchParams(window.location.search);
const username = params.get("username");
const isUserPage = Boolean(document.querySelector("#browse-description"));
let sort = "recent";
let page = 1;
let totalPages = 1;

function renderGalleries(galleries) {
  cards.replaceChildren();
  if (!galleries.length) {
    const empty = document.createElement("p");
    empty.textContent = "아직 공개된 전시 공간이 없습니다.";
    cards.appendChild(empty);
    return;
  }
  galleries.forEach((gallery) => {
    const card = document.createElement("article");
    card.className = "public-gallery-card";
    const viewUrl = `/gallery-view?galleryId=${encodeURIComponent(gallery.id)}`;
    const cardViewLink = document.createElement("a");
    cardViewLink.className = "public-gallery-card-overlay";
    cardViewLink.href = viewUrl;
    cardViewLink.setAttribute("aria-label", `${gallery.name} 전시 관람`);
    card.appendChild(cardViewLink);
    if (gallery.coverUrl) {
      const image = document.createElement("img");
      image.src = gallery.coverUrl;
      image.alt = `${gallery.name} 대표 이미지`;
      card.appendChild(image);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "public-gallery-card-cover";
      placeholder.textContent = "대표 이미지 없음";
      card.appendChild(placeholder);
    }
    const content = document.createElement("div");
    content.className = "public-gallery-card-content";
    const title = document.createElement("h2");
    title.textContent = gallery.name;
    const description = document.createElement("p");
    description.textContent = gallery.description || "전시 공간 소개가 없습니다.";
    const cardContent = [title, description];
    if (!isUserPage) {
      const owner = document.createElement("a");
      owner.className = "gallery-owner-link";
      owner.href = `/gallery-user?username=${encodeURIComponent(gallery.owner.username)}`;
      owner.textContent = `${gallery.owner.username}님의 전시 공간`;
      cardContent.push(owner);
    }
    const meta = document.createElement("p");
    meta.className = "gallery-meta";
    meta.textContent = `♡ ${gallery.likeCount} · ${new Date(gallery.createdAt).toLocaleDateString("ko-KR")}`;
    cardContent.push(meta);
    content.append(...cardContent);
    card.appendChild(content);
    cards.appendChild(card);
  });
}

async function loadGalleries() {
  errorMessage.textContent = "";
  if (isUserPage && !username) {
    throw new Error("사용자 정보가 지정되지 않았습니다.");
  }
  const endpoint = isUserPage
    ? `/api/users/${encodeURIComponent(username)}/galleries`
    : `/api/galleries?sort=${encodeURIComponent(sort)}&page=${page}`;
  const response = await fetch(endpoint);
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error?.message || "전시 공간을 불러오지 못했습니다.");
  }
  if (isUserPage) {
    document.querySelector("#browse-title").textContent =
      `${result.user.username}님의 전시 공간`;
    document.querySelector("#browse-description").textContent =
      `총 ${result.galleries.length}개의 전시 공간`;
    renderGalleries(result.galleries);
    return;
  }
  totalPages = result.pagination.totalPages;
  document.querySelector("#page-status").textContent =
    `${result.pagination.page} / ${totalPages}`;
  document.querySelector("#previous-page").disabled = page <= 1;
  document.querySelector("#next-page").disabled = page >= totalPages;
  renderGalleries(result.galleries);
}

const sortSelect = document.querySelector("#gallery-sort");
if (sortSelect) {
  sortSelect.addEventListener("change", () => {
    sort = sortSelect.value;
    page = 1;
    loadGalleries().catch((error) => {
      errorMessage.textContent = error.message;
    });
  });
  document.querySelector("#previous-page").addEventListener("click", () => {
    if (page <= 1) return;
    page -= 1;
    loadGalleries().catch((error) => {
      errorMessage.textContent = error.message;
    });
  });
  document.querySelector("#next-page").addEventListener("click", () => {
    if (page >= totalPages) return;
    page += 1;
    loadGalleries().catch((error) => {
      errorMessage.textContent = error.message;
    });
  });
} else {
  document.querySelector("#browse-title").textContent = username
    ? `${username}님의 전시 공간`
    : "전시 공간 둘러보기";
}

loadGalleries().catch((error) => {
  errorMessage.textContent = error.message;
});
