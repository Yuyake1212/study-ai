import { auth, db } from "./firebase.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  collection, addDoc, deleteDoc, doc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

(() => {
  const pages = ["home","materials","create","practice","exam","analysis","settings"];
  const titles = {home:"ホーム",materials:"教材ライブラリ",create:"教材を作成",practice:"ミニテスト",exam:"定期テスト対策",analysis:"学習分析",settings:"設定"};
  const $ = id => document.getElementById(id);
  let materials = [], selectedImage = "", currentUser = null, stopMaterials = null, toastTimer, cameraStream = null, ocrWorker = null, ocrBusy = false, ocrLibraryPromise = null;
  const LOCAL_KEY = "study-ai-materials-v1";

  function showToast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3000);
  }
  function navigate(page) {
    if (!pages.includes(page)) return;
    document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === "page-" + page));
    document.querySelectorAll(".nav-item[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === page));
    $("breadcrumbCurrent").textContent = titles[page];
    $("sidebar").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  document.addEventListener("click", event => {
    const target = event.target.closest("[data-page]");
    if (target) { event.preventDefault(); navigate(target.dataset.page); }
  });
  $("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
  $("todayLabel").textContent = new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(new Date());

  async function compressImage(file) {
    const bitmap = await createImageBitmap(file);
    let width = bitmap.width, height = bitmap.height;
    const maxSide = 1280;
    if (Math.max(width,height) > maxSide) {
      const scale = maxSide / Math.max(width,height);
      width = Math.round(width * scale); height = Math.round(height * scale);
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (let attempt=0; attempt<7; attempt++) {
      canvas.width = width; canvas.height = height;
      ctx.drawImage(bitmap,0,0,width,height);
      const quality = Math.max(.42,.76 - attempt*.055);
      const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",quality));
      if (!blob) throw new Error("画像を圧縮できませんでした");
      if (blob.size <= 470 * 1024) {
        const dataUrl = await new Promise((resolve,reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        bitmap.close();
        return dataUrl;
      }
      width = Math.round(width*.88); height = Math.round(height*.88);
    }
    bitmap.close();
    throw new Error("写真の容量を小さくできませんでした。別の写真をお試しください。");
  }
  function showPreview(dataUrl) {
    selectedImage = dataUrl;
    $("ocrButton").disabled = false;
    $("ocrStatus").textContent = "写真を読み取る準備ができました";
    $("photoPreview").hidden = false;
    $("photoPreview").replaceChildren();
    const img = document.createElement("img");
    img.src = dataUrl; img.alt = "教材写真のプレビュー";
    $("photoPreview").appendChild(img);
  }
  async function pickImage(input) {
    const file = input.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { showToast("画像ファイルを選択してください"); return; }
    if (file.size > 15*1024*1024) { showToast("元の写真は15MB以下にしてください"); input.value=""; return; }
    try {
      showToast("写真を圧縮しています…");
      const data = await compressImage(file);
      showPreview(data);
      showToast("写真を読み込みました（容量を圧縮済み）");
    } catch (error) { showToast(error.message || "写真を読み込めませんでした"); }
    input.value = "";
  }
  function stopCamera() {
    if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    $("cameraVideo").srcObject = null;
    $("cameraModal").hidden = true;
    $("capturePhoto").disabled = true;
  }
  async function openCamera() {
    $("cameraModal").hidden = false;
    $("cameraHint").textContent = "カメラを起動しています…";
    if (!navigator.mediaDevices?.getUserMedia) {
      $("cameraHint").textContent = "この環境では直接カメラを起動できません。写真選択を使ってください。";
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1600 }, height: { ideal: 1200 } },
        audio: false
      });
      $("cameraVideo").srcObject = cameraStream;
      await $("cameraVideo").play();
      $("cameraHint").textContent = "撮影したい教材を画面に合わせてください。";
      $("capturePhoto").disabled = false;
    } catch (error) {
      console.warn("Camera unavailable:", error);
      $("cameraHint").textContent = error.name === "NotAllowedError"
        ? "カメラの使用が許可されませんでした。ブラウザのカメラ許可を確認するか、写真を選択してください。"
        : "カメラを起動できませんでした。写真を選択してください。";
    }
  }
  async function captureCurrentPhoto() {
    const video = $("cameraVideo");
    if (!video.videoWidth || !video.videoHeight) { showToast("カメラ映像を取得できません"); return; }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight));
    canvas.width = Math.round(video.videoWidth*scale);
    canvas.height = Math.round(video.videoHeight*scale);
    canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",.78));
    if (!blob) { showToast("撮影した写真を処理できませんでした"); return; }
    stopCamera();
    const file = new File([blob],"study-photo.jpg",{type:"image/jpeg"});
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = $("materialPhoto");
    input.files = transfer.files;
    await pickImage(input);
    navigate("create");
  }
  function loadOCRLibrary() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (ocrLibraryPromise) return ocrLibraryPromise;
    ocrLibraryPromise = new Promise((resolve, reject) => {
      const urls = [
        "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
        "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js"
      ];
      let index = 0;
      const attempt = () => {
        if (window.Tesseract) return resolve(window.Tesseract);
        if (index >= urls.length) return reject(new Error("OCRライブラリを読み込めません。通信制限や広告ブロック設定を確認してください。"));
        const script = document.createElement("script");
        script.src = urls[index++];
        script.async = true;
        script.onload = () => window.Tesseract
          ? resolve(window.Tesseract)
          : attempt();
        script.onerror = attempt;
        document.head.appendChild(script);
      };
      attempt();
    }).catch(error => {
      ocrLibraryPromise = null;
      throw error;
    });
    return ocrLibraryPromise;
  }
  async function runOCR() {
    if (ocrBusy) return;
    if (!selectedImage) {
      $("ocrStatus").textContent = "先に教材の写真を撮影するか、選択してください";
      showToast("先に写真を追加してください");
      return;
    }
    const button = $("ocrButton");
    const status = $("ocrStatus");
    ocrBusy = true;
    button.disabled = true;
    button.textContent = "準備中…";
    status.textContent = "OCRライブラリを読み込んでいます…";
    try {
      const Tesseract = await loadOCRLibrary();
      if (!ocrWorker) {
        status.textContent = "日本語・英語の認識データを準備しています…";
        ocrWorker = await Tesseract.createWorker("jpn+eng", 1, {
          logger: message => {
            if (message.status === "loading language traineddata") {
              status.textContent = "日本語データを読み込んでいます… " + Math.round((message.progress || 0) * 100) + "%";
            } else if (message.status === "initializing tesseract") {
              status.textContent = "文字認識エンジンを初期化しています…";
            } else if (message.status === "recognizing text") {
              status.textContent = "文字を解析しています… " + Math.round((message.progress || 0) * 100) + "%";
            }
          }
        });
      }
      status.textContent = "写真の文字を解析しています…";
      const result = await ocrWorker.recognize(selectedImage);
      const recognized = (result.data.text || "").trim();
      if (!recognized) {
        status.textContent = "文字を読み取れませんでした。写真を明るくして撮り直してください";
        showToast("文字を認識できませんでした");
      } else {
        const field = $("materialText");
        field.value = field.value.trim()
          ? field.value.trim() + "\\n\\n" + recognized
          : recognized;
        status.textContent = "読み取り完了。文章を確認・編集してください";
        showToast("写真から文字を読み取りました");
        field.focus();
      }
    } catch (error) {
      console.error("OCR error:", error);
      status.textContent = error.message || "読み取りに失敗しました。通信を確認してください";
      showToast(error.message || "OCRに失敗しました。通信を確認してください");
    } finally {
      ocrBusy = false;
      button.disabled = !selectedImage;
      button.textContent = "写真から文字を読み取る";
    }
  }
  $("ocrButton").addEventListener("click", runOCR);
  $("homeUpload").addEventListener("click", () => $("homeFile").click());
  $("homeCamera").addEventListener("click", () => { navigate("create"); openCamera(); });
  $("homeFile").addEventListener("change", async e => { await pickImage(e.target); if(selectedImage) navigate("create"); });
  $("homeCameraFile").addEventListener("change", async e => { await pickImage(e.target); if(selectedImage) navigate("create"); });
  $("selectPhoto").addEventListener("click", () => $("materialPhoto").click());
  $("takePhoto").addEventListener("click", openCamera);
  $("materialPhoto").addEventListener("change", e => pickImage(e.target));
  $("cameraPhoto").addEventListener("change", e => pickImage(e.target));
  $("closeCamera").addEventListener("click", stopCamera);
  $("cameraModal").addEventListener("click",e=>{if(e.target===$("cameraModal"))stopCamera();});
  $("capturePhoto").addEventListener("click",captureCurrentPhoto);
  $("cameraFallback").addEventListener("click",()=>{stopCamera();$("materialPhoto").click();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"){if(!$("cameraModal").hidden)stopCamera();if(!$("detailModal").hidden)$("detailModal").hidden=true;}});

  function renderMaterials() {
    $("materialCount").textContent = materials.length;
    const term = ($("materialSearch").value || "").trim().toLowerCase();
    const filtered = materials.filter(m => [m.title,m.subject,m.unit,m.text].join(" ").toLowerCase().includes(term));
    const list = $("materialsList"); list.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("div"); empty.className="empty-state";
      const icon=document.createElement("div"); icon.className="empty-icon"; icon.textContent="▤";
      const strong=document.createElement("strong"); strong.textContent=term?"該当する教材がありません":"教材がありません";
      const p=document.createElement("p"); p.textContent=term?"検索条件を変えてみてください":"写真や教材を追加すると、ここに表示されます。";
      empty.append(icon,strong,p); list.appendChild(empty); return;
    }
    filtered.forEach(material => {
      const item=document.createElement("article"); item.className="material-item material-clickable"; item.tabIndex=0; item.setAttribute("role","button"); item.setAttribute("aria-label",material.title+" の詳細を開く");
      item.addEventListener("click",()=>openMaterialDetail(material));
      item.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openMaterialDetail(material);}});
      if(material.image){const img=document.createElement("img");img.className="material-thumb";img.src=material.image;img.alt="";item.appendChild(img);}
      else{const thumb=document.createElement("div");thumb.className="material-thumb";thumb.textContent="▤";item.appendChild(thumb);}
      const info=document.createElement("div");info.className="material-info";
      const title=document.createElement("strong");title.textContent=material.title;
      const meta=document.createElement("small");meta.textContent=[material.subject,material.unit].filter(Boolean).join(" ・ ")||"教科未設定";
      info.append(title,meta);
      if(material.text){const snippet=document.createElement("small");snippet.className="material-snippet";snippet.textContent=material.text;info.appendChild(snippet);}
      const del=document.createElement("button");del.className="delete-btn";del.textContent="削除";
      del.addEventListener("click",async(e)=>{e.stopPropagation();if(!confirm("この教材を削除しますか？"))return;try{if(currentUser)await deleteDoc(doc(db,"users",currentUser.uid,"materials",material.id));else{materials=materials.filter(m=>m.id!==material.id);saveLocal();renderMaterials();}showToast("教材を削除しました");}catch(e){showToast("削除できませんでした。通信を確認してください");}});
      item.append(info,del);list.appendChild(item);
    });
  }
  function openMaterialDetail(material) {
    $("detailTitle").textContent = material.title || "教材の詳細";
    const area = $("detailContent"); area.replaceChildren();
    const meta = document.createElement("p"); meta.className="detail-meta";
    meta.textContent = [material.subject,material.unit].filter(Boolean).join(" ・ ") || "教科・単元未設定";
    area.appendChild(meta);
    if (material.image) {
      const image = document.createElement("img"); image.className="detail-image";
      image.src=material.image; image.alt=material.title+" の教材写真"; area.appendChild(image);
    }
    const label = document.createElement("h3"); label.className="detail-section-title"; label.textContent="教材の文章・メモ";
    const body = document.createElement("p"); body.className="detail-text";
    body.textContent = material.text?.trim() || "文章・メモはまだ登録されていません。";
    area.append(label,body);
    const date = document.createElement("small"); date.className="detail-date";
    date.textContent = material.createdAt ? "登録日："+new Intl.DateTimeFormat("ja-JP",{dateStyle:"medium"}).format(new Date(material.createdAt)) : "";
    area.appendChild(date);
    $("detailModal").hidden=false;
  }
  $("closeDetail").addEventListener("click",()=>$("detailModal").hidden=true);
  $("detailCloseButton").addEventListener("click",()=>$("detailModal").hidden=true);
  $("detailModal").addEventListener("click",e=>{if(e.target===$("detailModal"))$("detailModal").hidden=true;});
  function saveLocal(){try{localStorage.setItem(LOCAL_KEY,JSON.stringify(materials));}catch(e){showToast("端末内の保存容量が不足しています");}}
  $("materialSearch").addEventListener("input",renderMaterials);

  $("saveMaterial").addEventListener("click",async()=>{
    const title=$("materialTitle").value.trim();
    if(!title){showToast("教材名を入力してください");$("materialTitle").focus();return;}
    const record={title,subject:$("materialSubject").value,unit:$("materialUnit").value.trim(),image:selectedImage,text:$("materialText").value.trim(),createdAt:Date.now()};
    const button=$("saveMaterial");button.disabled=true;button.textContent="保存中…";
    try{
      if(currentUser){
        await addDoc(collection(db,"users",currentUser.uid,"materials"),record);
        showToast("教材をFirestoreに保存しました");
      }else{
        record.id="local-"+Date.now();materials.unshift(record);saveLocal();renderMaterials();
        showToast("この端末に保存しました。別端末同期にはログインが必要です");
      }
      $("materialTitle").value="";$("materialSubject").value="";$("materialUnit").value="";
      $("materialText").value="";$("materialPhoto").value="";$("cameraPhoto").value="";
      $("photoPreview").hidden=true;$("photoPreview").replaceChildren();selectedImage="";$("ocrButton").disabled=true;$("ocrStatus").textContent="写真を追加するとOCRを使えます";
      navigate("materials");
    }catch(error){
      console.error(error);
      showToast(error.code==="permission-denied"?"Firestoreのセキュリティルールを確認してください":"保存できませんでした。通信・Firestore設定を確認してください");
    }finally{button.disabled=false;button.textContent="教材を保存";}
  });

  function setAuthView(user){
    currentUser=user;
    $("authSignedOut").hidden=!!user;$("authSignedIn").hidden=!user;
    $("authStatus").textContent=user?"ログイン済みです。教材はFirestoreに同期されます。":"ゲスト状態です。教材はこの端末内に保存されます。";
    $("authUserEmail").textContent=user?.email||"";
    const mini=document.querySelector(".profile-mini");
    if(mini){mini.querySelector("strong").textContent=user?(user.email||"ログイン中"):"ゲスト";mini.querySelector("small").textContent=user?"クラウド同期 ON":"この端末に保存";}
    if(stopMaterials){stopMaterials();stopMaterials=null;}
    if(user){
      $("authStatus").textContent="教材をクラウドから読み込んでいます…";
      const q=query(collection(db,"users",user.uid,"materials"),orderBy("createdAt","desc"));
      stopMaterials=onSnapshot(q,snapshot=>{
        materials=snapshot.docs.map(d=>({id:d.id,...d.data()}));
        $("authStatus").textContent="Firestore同期中。別端末でも同じ教材を確認できます。";
        renderMaterials();
      },error=>{
        console.error(error);$("authStatus").textContent="Firestoreを読み込めません。データベースとルールを確認してください。";
        showToast("教材の同期に失敗しました");
      });
    }else{
      try{materials=JSON.parse(localStorage.getItem(LOCAL_KEY)||"[]");}catch{materials=[];}
      renderMaterials();
    }
  }
  function authErrorMessage(error){
    const messages={
      "auth/email-already-in-use":"このメールアドレスはすでに登録されています。",
      "auth/invalid-email":"メールアドレスの形式を確認してください。",
      "auth/weak-password":"パスワードは6文字以上にしてください。",
      "auth/invalid-credential":"メールアドレスまたはパスワードが違います。",
      "auth/user-disabled":"このアカウントは利用できません。",
      "auth/too-many-requests":"試行回数が多すぎます。少し時間をおいてください。",
      "auth/operation-not-allowed":"Firebaseコンソールでメール/パスワード認証を有効にしてください。",
      "auth/network-request-failed":"通信に失敗しました。接続を確認してください。"
    };return messages[error.code]||"認証に失敗しました："+(error.message||error.code);
  }
  $("signUpButton").addEventListener("click",async()=>{
    const email=$("authEmail").value.trim(),password=$("authPassword").value;
    if(!email||!password){showToast("メールアドレスとパスワードを入力してください");return;}
    try{await createUserWithEmailAndPassword(auth,email,password);showToast("アカウントを作成しました");}
    catch(e){showToast(authErrorMessage(e));}
  });
  $("signInButton").addEventListener("click",async()=>{
    const email=$("authEmail").value.trim(),password=$("authPassword").value;
    if(!email||!password){showToast("メールアドレスとパスワードを入力してください");return;}
    try{await signInWithEmailAndPassword(auth,email,password);showToast("ログインしました");}
    catch(e){showToast(authErrorMessage(e));}
  });
  $("signOutButton").addEventListener("click",async()=>{try{await signOut(auth);showToast("ログアウトしました");}catch(e){showToast("ログアウトに失敗しました");}});
  onAuthStateChanged(auth,setAuthView,()=>{ $("authStatus").textContent="Firebaseに接続できません。設定を確認してください。";showToast("Firebaseへの接続を確認できませんでした");});
  renderMaterials();
})();