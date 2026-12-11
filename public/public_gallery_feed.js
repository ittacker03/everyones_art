const feed = document.querySelector("#community-gallery-cards");
const error = document.querySelector("#community-gallery-error");

async function loadCommunityGalleries() {
  const response = await fetch("/api/galleries?sort=recent&page=1");
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error?.message || "전시 공간을 불러오지 못했습니다.");
  }
  const galleries = result.galleries.slice(0, 6);
  feed.replaceChildren();
  if (!galleries.length) {
    const empty = document.createElement("p");
    empty.textContent = "아직 공개된 전시 공간이 없습니다.";
    feed.appendChild(empty);
    return;
  }
  galleries.forEach((gallery) => {
    const card = document.createElement("article");
    card.className = "community-gallery-card";
    const viewUrl = `/gallery-view?galleryId=${encodeURIComponent(gallery.id)}`;
    const cardViewLink = document.createElement("a");
    cardViewLink.className = "community-gallery-card-overlay";
    cardViewLink.href = viewUrl;
    cardViewLink.setAttribute("aria-label", `${gallery.name} 관람하기`);
    card.appendChild(cardViewLink);
    if (gallery.coverUrl) {
      const cover = document.createElement("img");
      cover.src = gallery.coverUrl;
      cover.alt = `${gallery.name} 대표 이미지`;
      card.appendChild(cover);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "community-gallery-placeholder";
      placeholder.textContent = "대표 이미지 없음";
      card.appendChild(placeholder);
    }
    const content = document.createElement("div");
    content.className = "community-gallery-card-content";
    const title = document.createElement("strong");
    title.textContent = gallery.name;
    const owner = document.createElement("a");
    owner.className = "gallery-owner-link";
    owner.href = `/gallery-user?username=${encodeURIComponent(gallery.owner.username)}`;
    owner.textContent = `${gallery.owner.username}님의 전시 공간`;
    content.append(title, owner);
    card.appendChild(content);
    feed.appendChild(card);
  });
}

loadCommunityGalleries().catch((loadError) => {
  error.textContent = loadError.message;
});
