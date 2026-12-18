import { auth } from "./firebase.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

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
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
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

  function setAuthView(user) {
    $("authSignedOut").hidden = !!user;
    $("authSignedIn").hidden = !user;
    $("authStatus").textContent = user ? "Firebase Authenticationに接続済みです。" : "ゲスト状態です。メールアドレスで登録・ログインできます。";
    $("authUserEmail").textContent = user?.email || "";
    const mini = document.querySelector(".profile-mini");
    if (mini) {
      mini.querySelector("strong").textContent = user ? (user.email || "ログイン中") : "ゲスト";
      mini.querySelector("small").textContent = user ? "アカウントで利用中" : "学習を始めましょう";
    }
  }
  function authErrorMessage(error) {
    const messages = {
      "auth/email-already-in-use":"このメールアドレスはすでに登録されています。",
      "auth/invalid-email":"メールアドレスの形式を確認してください。",
      "auth/weak-password":"パスワードは6文字以上にしてください。",
      "auth/invalid-credential":"メールアドレスまたはパスワードが違います。",
      "auth/user-disabled":"このアカウントは利用できません。",
      "auth/too-many-requests":"試行回数が多すぎます。少し時間をおいてください。",
      "auth/operation-not-allowed":"Firebaseコンソールでメール/パスワード認証を有効にしてください。",
      "auth/network-request-failed":"通信に失敗しました。接続を確認してください。"
    };
    return messages[error.code] || "認証に失敗しました：" + (error.message || error.code);
  }
  $("signUpButton").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    if (!email || !password) { showToast("メールアドレスとパスワードを入力してください"); return; }
    try {
      await createUserWithEmailAndPassword(auth,email,password);
      showToast("アカウントを作成しました");
    } catch (error) { showToast(authErrorMessage(error)); }
  });
  $("signInButton").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    if (!email || !password) { showToast("メールアドレスとパスワードを入力してください"); return; }
    try {
      await signInWithEmailAndPassword(auth,email,password);
      showToast("ログインしました");
    } catch (error) { showToast(authErrorMessage(error)); }
  });
  $("signOutButton").addEventListener("click", async () => {
    try { await signOut(auth); showToast("ログアウトしました"); }
    catch (error) { showToast("ログアウトに失敗しました"); }
  });
  onAuthStateChanged(auth, setAuthView, () => {
    $("authStatus").textContent = "Firebaseに接続できません。設定を確認してください。";
    showToast("Firebaseへの接続を確認できませんでした");
  });
})();