(() => {
  const pages = ["home","materials","create","practice","exam","analysis","settings"];
  const titles = {home:"ホーム",materials:"教材ライブラリ",create:"教材を作成",practice:"ミニテスト",exam:"定期テスト対策",analysis:"学習分析",settings:"設定"};
  const $ = (id) => document.getElementById(id);
  let materials = [];
  let selectedImage = "";
  let toastTimer;

  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
  }
  function navigate(page) {
    if (!pages.includes(page)) return;
    document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === "page-" + page));
    document.querySelectorAll(".nav-item[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === page));
    $("breadcrumbCurrent").textContent = titles[page];
    $("sidebar").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  document.addEventListener("click", (event) => {
    const target = event.target.closest("[data-page]");
    if (target) { event.preventDefault(); navigate(target.dataset.page); }
  });
  $("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
  $("todayLabel").textContent = new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(new Date());

  function pickImage(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { showToast("画像ファイルを選択してください"); return; }
    if (file.size > 8 * 1024 * 1024) { showToast("画像は8MB以下にしてください"); input.value=""; return; }
    const reader = new FileReader();
    reader.onload = () => {
      selectedImage = reader.result;
      $("photoPreview").hidden = false;
      $("photoPreview").innerHTML = "";
      const img = document.createElement("img");
      img.src = selectedImage;
      img.alt = "選択した教材のプレビュー";
      $("photoPreview").appendChild(img);
      showToast("写真を読み込みました");
    };
    reader.readAsDataURL(file);
  }
  $("homeUpload").addEventListener("click", () => $("homeFile").click());
  $("homeFile").addEventListener("change", (e) => { pickImage(e.target); if(e.target.files.length) navigate("create"); });
  $("selectPhoto").addEventListener("click", () => $("materialPhoto").click());
  $("materialPhoto").addEventListener("change", (e) => pickImage(e.target));

  function renderMaterials() {
    $("materialCount").textContent = materials.length;
    const query = ($("materialSearch").value || "").trim().toLowerCase();
    const filtered = materials.filter(m => (m.title+" "+m.subject+" "+m.unit).toLowerCase().includes(query));
    const list = $("materialsList");
    list.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.innerHTML = '<div class="empty-icon">▤</div><strong>'+(query?"該当する教材がありません":"教材がありません")+'</strong><p>'+(query?"検索条件を変えてみてください":"写真や教材を追加すると、ここに表示されます。")+'</p>';
      list.appendChild(empty);
      return;
    }
    filtered.forEach(material => {
      const item = document.createElement("article");
      item.className = "material-item";
      if (material.image) {
        const img = document.createElement("img"); img.className="material-thumb"; img.src=material.image; img.alt=""; item.appendChild(img);
      } else {
        const thumb = document.createElement("div"); thumb.className="material-thumb"; thumb.style.display="grid"; thumb.style.placeItems="center"; thumb.textContent="▤"; item.appendChild(thumb);
      }
      const info = document.createElement("div"); info.className="material-info";
      const title = document.createElement("strong"); title.textContent=material.title;
      const meta = document.createElement("small"); meta.textContent=[material.subject,material.unit].filter(Boolean).join(" ・ ") || "教科未設定";
      info.append(title,meta);
      const del = document.createElement("button"); del.className="delete-btn"; del.textContent="削除"; del.addEventListener("click",()=>{materials=materials.filter(m=>m.id!==material.id);renderMaterials();showToast("教材を削除しました");});
      item.append(info,del); list.appendChild(item);
    });
  }
  $("materialSearch").addEventListener("input", renderMaterials);
  $("saveMaterial").addEventListener("click", () => {
    const title = $("materialTitle").value.trim();
    if (!title) { showToast("教材名を入力してください"); $("materialTitle").focus(); return; }
    materials.unshift({id:Date.now(),title,subject:$("materialSubject").value,unit:$("materialUnit").value.trim(),image:selectedImage});
    $("materialTitle").value=""; $("materialSubject").value=""; $("materialUnit").value="";
    $("materialPhoto").value=""; $("photoPreview").hidden=true; $("photoPreview").innerHTML=""; selectedImage="";
    renderMaterials(); navigate("materials"); showToast("教材を仮保存しました");
  });
  renderMaterials();
})();