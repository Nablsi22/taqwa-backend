// =============================================================================
// Al-Taqwa web — start-up. Flutter replaces the two {{…}} tokens at build time.
//
// 1. Starts loading the Firebase JS SDK — vendored in vendor/firebase/, never
//    from a CDN — when the server has push configured. It is published as the
//    window globals FlutterFire looks for (`firebase_core`,
//    `firebase_messaging`), so FlutterFire never injects its own inline
//    loader script, which the page's Content-Security-Policy would refuse.
//    `window.taqwaFirebaseReady` lets the Dart side wait for it (bounded).
// 2. On the iPhone and iPad, gives the app the whole screen and keeps it
//    there (see "The iPhone's screen" below).
// 3. Starts Flutter, and removes the HTML splash on the app's first frame.
//
// Refs: https://docs.flutter.dev/platform-integration/web/initialization
//       https://github.com/flutter/flutter/issues/84833  (safe areas on iOS)
// =============================================================================

(()=>{var C={blink:!0,gecko:!1,webkit:!1,unknown:!1},A=()=>navigator.vendor==="Google Inc."||navigator.userAgent.includes("Edg/")?"blink":navigator.vendor==="Apple Computer, Inc."?"webkit":navigator.vendor===""&&navigator.userAgent.includes("Firefox")?"gecko":"unknown",T=A(),x=()=>typeof ImageDecoder>"u"?!1:T==="blink",R=()=>typeof Intl.v8BreakIterator<"u"&&typeof Intl.Segmenter<"u",j=()=>typeof window.TextCluster<"u",B=()=>{let n=[0,97,115,109,1,0,0,0,1,5,1,95,1,120,0];return WebAssembly.validate(new Uint8Array(n))},K=()=>{let n=document.createElement("canvas");return n.width=1,n.height=1,n.getContext("webgl2")!=null?2:n.getContext("webgl")!=null?1:-1},$=()=>window.chrome&&chrome.runtime&&chrome.runtime.id,f={browserEngine:T,hasImageCodecs:x(),hasChromiumBreakIterators:R(),hasTextCluster:j(),supportsWasmGC:B(),crossOriginIsolated:window.crossOriginIsolated,webGLVersion:K(),isChromeExtension:$()};function m(...n){return new URL(W(...n),document.baseURI).toString()}function W(...n){return n.filter(e=>!!e).map((e,s)=>s===0?L(e):F(L(e))).filter(e=>e.length).join("/")}function F(n){let e=0;for(;e<n.length&&n.charAt(e)==="/";)e++;return n.substring(e)}function L(n){let e=n.length;for(;e>0&&n.charAt(e-1)==="/";)e--;return n.substring(0,e)}function _(n,e){return n.canvasKitBaseUrl?n.canvasKitBaseUrl:e.engineRevision&&!e.useLocalCanvasKit?W("https://www.gstatic.com/flutter-canvaskit",e.engineRevision):"canvaskit"}var g=class{constructor(){this._scriptLoaded=!1}setTrustedTypesPolicy(e){this._ttPolicy=e}async loadEntrypoint(e){let{entrypointUrl:s=m("main.dart.js"),onEntrypointLoaded:t,nonce:r}=e||{};return this._loadJSEntrypoint(s,t,r)}async load(e,s,t,r,i){i??=a=>{a.initializeEngine(t).then(l=>l.runApp())};let{entrypointBaseUrl:o}=t,{entryPointBaseUrl:c}=t;if(!o&&c&&(console.warn("[deprecated] `entryPointBaseUrl` is deprecated and will be removed in a future release. Use `entrypointBaseUrl` instead."),o=c),e.compileTarget==="dart2wasm")return this._loadWasmEntrypoint(e,s,o,i);{let a=e.mainJsPath??"main.dart.js",l=m(o,a);return this._loadJSEntrypoint(l,i,r)}}didCreateEngineInitializer(e){typeof this._didCreateEngineInitializerResolve=="function"&&(this._didCreateEngineInitializerResolve(e),this._didCreateEngineInitializerResolve=null,delete _flutter.loader.didCreateEngineInitializer),typeof this._onEntrypointLoaded=="function"&&this._onEntrypointLoaded(e)}_loadJSEntrypoint(e,s,t){let r=typeof s=="function";if(!this._scriptLoaded){this._scriptLoaded=!0;let i=this._createScriptTag(e,t);if(r)console.debug("Injecting <script> tag. Using callback."),this._onEntrypointLoaded=s,document.head.append(i);else return new Promise((o,c)=>{console.debug("Injecting <script> tag. Using Promises. Use the callback approach instead!"),this._didCreateEngineInitializerResolve=o,i.addEventListener("error",c),document.head.append(i)})}}async _loadWasmEntrypoint(e,s,t,r){if(!this._scriptLoaded){this._scriptLoaded=!0,this._onEntrypointLoaded=r;let{mainWasmPath:i,jsSupportRuntimePath:o}=e,c=m(t,i),a=m(t,o);this._ttPolicy!=null&&(a=this._ttPolicy.createScriptURL(a));let p=(await import(a)).compileStreaming(fetch(c)),d;e.renderer==="skwasm"?d=(async()=>{let u=await s.skwasm;return window._flutter_skwasmInstance=u,{skwasm:u.wasmExports,skwasmWrapper:u,ffi:{memory:u.wasmMemory}}})():d=Promise.resolve({}),await(await(await p).instantiate(await d)).invokeMain()}}_createScriptTag(e,s){let t=document.createElement("script");t.type="application/javascript",s&&(t.nonce=s);let r=e;return this._ttPolicy!=null&&(r=this._ttPolicy.createScriptURL(e)),t.src=r,t}};async function E(n,e,s){if(e<0)return n;let t,r=new Promise((i,o)=>{t=setTimeout(()=>{o(new Error(`${s} took more than ${e}ms to resolve. Moving on.`,{cause:E}))},e)});return Promise.race([n,r]).finally(()=>{clearTimeout(t)})}var v=class{setTrustedTypesPolicy(e){this._ttPolicy=e}loadServiceWorker(e){if(!e||!("serviceWorker"in navigator))return Promise.resolve();let s=()=>{console.warn(`Loading the service worker using Flutter bootstrap is deprecated and will stop working in a future release.
For more details, see: https://github.com/flutter/flutter/issues/156910`)},t=()=>{let{serviceWorkerVersion:r,serviceWorkerUrl:i=m(`flutter_service_worker.js?v=${r}`),timeoutMillis:o=4e3}=e,c=i;this._ttPolicy!=null&&(c=this._ttPolicy.createScriptURL(c));let a=navigator.serviceWorker.register(c).then(l=>this._getNewServiceWorker(l,r)).then(this._waitForServiceWorkerActivation);return E(a,o,"prepareServiceWorker")};return e.serviceWorkerUrl!=null?(s(),t()):navigator.serviceWorker.getRegistration().then(r=>r?t():Promise.resolve())}async _getNewServiceWorker(e,s){if(!e.active&&(e.installing||e.waiting))return console.debug("Installing/Activating first service worker."),e.installing||e.waiting;if(e.active.scriptURL.endsWith(s))return console.debug("Loading from existing service worker."),e.active;{let t=await e.update();return console.debug("Updating service worker."),t.installing||t.waiting||t.active}}async _waitForServiceWorkerActivation(e){if(!e||e.state==="activated")if(e){console.debug("Service worker already active.");return}else throw new Error("Cannot activate a null service worker!");return new Promise((s,t)=>{e.addEventListener("statechange",()=>{e.state==="activated"&&(console.debug("Activated new service worker."),s())})})}};var y=class{constructor(e,s="flutter-js"){let t=e||[/\.js$/,/\.mjs$/];window.trustedTypes&&(this.policy=trustedTypes.createPolicy(s,{createScriptURL:function(r){if(r.startsWith("blob:"))return r;let i=new URL(r,window.location),o=i.pathname.split("/").pop();if(t.some(a=>a.test(o)))return i.toString();console.error("URL rejected by TrustedTypes policy",s,":",r,"(download prevented)")}}))}};var b=(n,e)=>{let s=window._flutter?.buildConfig?.wasmHashes,t=s?.[e];if(!t&&e.includes("/")){let a=e.split("/").pop();t=s?.[a]}let r="crossOriginStorage"in navigator&&"requestFileHandles"in navigator.crossOriginStorage;r&&console.log("Cross-Origin Storage is supported. See https://wicg.github.io/cross-origin-storage/ for more details.");let i=async a=>{let l={algorithm:"SHA-256",value:a};try{let[p]=await navigator.crossOriginStorage.requestFileHandles([l]),d=await p.getFile();return new Response(d,{headers:{"Content-Type":"application/wasm"}})}catch(p){p.name==="NotAllowedError"?console.warn(`Not allowed to retrieve ${e} (hash: ${a}).`):p.name!=="NotFoundError"&&console.warn(`Unexpected error during retrieval of ${e} (hash: ${a}).`,p)}},o=async()=>{if(r&&t){let l=await i(t);if(l)return l}let a=await fetch(n);if(r&&t&&a.ok){let l={algorithm:"SHA-256",value:t},p=a.clone();(async()=>{try{let d=await p.blob(),[h]=await navigator.crossOriginStorage.requestFileHandles([l],{create:!0}),w=await h.createWritable();await w.write(d),await w.close()}catch(d){console.warn(`Error storing ${e} (hash: ${t}):`,d)}})()}return a},c=WebAssembly.compileStreaming(o());return(a,l)=>((async()=>{let p=await c,d=await WebAssembly.instantiate(p,a);l(d,p)})(),{})};var I=(n,e,s,t)=>(window.flutterCanvasKitLoaded=(async()=>{if(window.flutterCanvasKit)return window.flutterCanvasKit;let r=s.hasChromiumBreakIterators&&s.hasImageCodecs;if(!r&&e.canvasKitVariant=="chromium")throw"Chromium CanvasKit variant specifically requested, but unsupported in this browser";let i=r&&e.canvasKitVariant!=="full",o=i&&e.preferWebParagraph&&s.hasTextCluster,c=t;o?c=m(c,"webparagraph"):i&&(c=m(c,"chromium"));let a=m(c,"canvaskit.js");n.flutterTT.policy&&(a=n.flutterTT.policy.createScriptURL(a));let l="canvaskit.wasm";o?l="webparagraph/canvaskit.wasm":i&&(l="chromium/canvaskit.wasm");let p=b(m(c,"canvaskit.wasm"),l),d=await import(a);return window.flutterCanvasKit=await d.default({instantiateWasm:p}),window.flutterCanvasKit})(),window.flutterCanvasKitLoaded);var U=async(n,e,s,t)=>{let i=!s.hasImageCodecs||!s.hasChromiumBreakIterators?"skwasm_heavy":e.enableWimp?"wimp":"skwasm",o=m(t,`${i}.js`),c=o;n.flutterTT.policy&&(c=n.flutterTT.policy.createScriptURL(c));let a=b(m(t,`${i}.wasm`),`${i}.wasm`),l=await import(c);return!s.crossOriginIsolated&&!e.forceSingleThreadedSkwasm&&!e.suppressMultithreadingWarning&&console.warn(`Flutter Web: Skwasm uses multi-threading and web workers for better performance, but your page needs to be cross-origin isolated to support multi-threading. Skwasm will run in single-threaded mode.
To enable multithreading, serve your app with these HTTP response headers:
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
See https://web.dev/articles/coop-coep for guidance.
To silence this warning, set \`suppressMultithreadingWarning: true\` in your Flutter configuration.`),await l.default({skwasmSingleThreaded:e.enableWimp||!s.crossOriginIsolated||s.isChromeExtension||e.forceSingleThreadedSkwasm,instantiateWasm:a,locateFile:(p,d)=>p.endsWith(".ww.js")?URL.createObjectURL(new Blob([`
"use strict";

let eventListener;
eventListener = (message) => {
    const pendingMessages = [];
    const data = message.data;
    data["instantiateWasm"] = (info,receiveInstance) => {
        const instance = new WebAssembly.Instance(data["wasm"], info);
        return receiveInstance(instance, data["wasm"])
    };
    import(data.js).then(async (skwasm) => {
        await skwasm.default(data);

        removeEventListener("message", eventListener);
        for (const message of pendingMessages) {
            dispatchEvent(message);
        }
    });
    removeEventListener("message", eventListener);
    eventListener = (message) => {

        pendingMessages.push(message);
    };

    addEventListener("message", eventListener);
};
addEventListener("message", eventListener);
`],{type:"application/javascript"})):m(t,p),mainScriptUrlOrBlob:o})};var P=f.supportsWasmGC,k=class{async loadEntrypoint(e){let{serviceWorker:s,...t}=e||{},r=new y,i=new v;i.setTrustedTypesPolicy(r.policy),await i.loadServiceWorker(s).catch(c=>{console.warn("Exception while loading service worker:",c)});let o=new g;return o.setTrustedTypesPolicy(r.policy),this.didCreateEngineInitializer=o.didCreateEngineInitializer.bind(o),o.loadEntrypoint(t)}async load({serviceWorkerSettings:e,onEntrypointLoaded:s,nonce:t,config:r}={}){r??={};let i=_flutter.buildConfig;if(!i)throw"FlutterLoader.load requires _flutter.buildConfig to be set";let o=r.wasmAllowList?.[f.browserEngine]??C[f.browserEngine],c=u=>{switch(u){case"skwasm":return P?f.webGLVersion>0?o?null:`Skwasm is disabled by your wasmAllowList configuration for browser engine "${f.browserEngine}".`:"Skwasm requires WebGL support; this browser does not provide it.":"Skwasm requires WasmGC support; this browser does not implement it yet.";default:return null}},a=u=>u.compileTarget==="dart2wasm"&&!P?"dart2wasm requires WasmGC support; this browser does not implement it yet.":r.renderer&&r.renderer!=u.renderer?`The application is configured to use the "${r.renderer}" renderer; this build targets "${u.renderer}".`:c(u.renderer),l,p=[];for(let u of i.builds){let S=a(u);if(S===null){l=u;break}p.push({candidate:u,reason:S})}if(r.verboseBuildSelection)for(let u of p)console.warn(`Flutter Web: build ${u.candidate.compileTarget}/${u.candidate.renderer} was skipped: ${u.reason}`);if(!l)throw console.warn("Flutter Web: no compatible build found for this browser."+(r.verboseBuildSelection?"":" Set `verboseBuildSelection: true` in your Flutter configuration to see why each candidate was rejected.")),new Error("FlutterLoader could not find a build compatible with configuration and environment.");let d={};d.flutterTT=new y,e&&(d.serviceWorkerLoader=new v,d.serviceWorkerLoader.setTrustedTypesPolicy(d.flutterTT.policy),await d.serviceWorkerLoader.loadServiceWorker(e).catch(u=>{console.warn("Exception while loading service worker:",u)}));let h=_(r,i);l.renderer==="canvaskit"?d.canvasKit=I(d,r,f,h):l.renderer==="skwasm"&&(d.skwasm=U(d,r,f,h));let w=new g;return w.setTrustedTypesPolicy(d.flutterTT.policy),this.didCreateEngineInitializer=w.didCreateEngineInitializer.bind(w),w.load(l,d,r,t,s)}};window._flutter||(window._flutter={});window._flutter.loader||(window._flutter.loader=new k);})();
//# sourceMappingURL=flutter.js.map

if (!window._flutter) {
  window._flutter = {};
}
_flutter.buildConfig = {"engineRevision":"5f77625673248ee5846fbcaf5d3e1a3878386fd7","wasmHashes":{"canvaskit.wasm":"2898c0795cf4a694e86ee3445c7414c2503fbcb46967154762f50ebde988da04","chromium/canvaskit.wasm":"ba4024133403777f41c709b9e76e9f4bdb76c73d33adba8645527a59d815d824","skwasm.wasm":"a957befea55cf597eeebcf3286f1b88f463f3ad8bfc13e55aa8f5d34cd2ade4d","skwasm_heavy.wasm":"781a14fc7e9cd387ee6df4a056f62af7e940c60cc42ce04571cc2e810042c588","webparagraph/canvaskit.wasm":"7a61c4ad71781875a80bbfc5ee6e49686dd190d629e0fe986d3ecc05ada58856","wimp.wasm":"7474f6074c42c4be503c9059c9b5058e468a68a8917ac6c3607f0da4922f7e5a"},"builds":[{"compileTarget":"dart2js","renderer":"canvaskit","mainJsPath":"main.dart.js"},{}],"useLocalCanvasKit":true};


(function () {
  'use strict';

  var FIREBASE_TIMEOUT_MS = 8000;

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('timeout')); }, ms);
      }),
    ]);
  }

  function loadFirebase() {
    if (!self.TAQWA_FIREBASE_CONFIG) return Promise.resolve(false);
    var base = new URL('vendor/firebase/', document.baseURI).href;
    return withTimeout(
      Promise.all([
        import(base + 'firebase-app.js'),
        import(base + 'firebase-messaging.js'),
      ]),
      FIREBASE_TIMEOUT_MS
    ).then(function (modules) {
      window.firebase_core = modules[0];
      window.firebase_messaging = modules[1];
      return true;
    }).catch(function (error) {
      // Push is optional: the app runs without it.
      console.warn('Taqwa: push notifications unavailable', error);
      return false;
    });
  }

  window.taqwaFirebaseReady = loadFirebase();

  // ── The colour above the page ──────────────────────────────────────────
  //
  // The strip behind the clock takes the colour of the page's own top edge.
  // The app names that colour through its status-bar style (PageTop in
  // lib/core/web/web_screen.dart), which Flutter writes to #flutterweb-theme.
  // Browsers read the FIRST theme-color on the page, ours in index.html, so
  // it is copied there. A page that names none gets the mosque's blue.
  var DEFAULT_TOP = '#1B4F72';
  // MaterialApp's own colour on the web: "not a page's colour, ignore".
  var NOT_A_PAGE = '#010203';

  function paintTop() {
    var said = document.getElementById('flutterweb-theme');
    var color = said ? said.content.trim() : '';
    if (color.toLowerCase() === NOT_A_PAGE) return;
    if (!/^#[0-9a-f]{6}$/i.test(color)) color = DEFAULT_TOP;
    var ours = document.querySelector('meta[name="theme-color"]:not(#flutterweb-theme)');
    if (ours && ours.content !== color) ours.content = color;
    if (!document.getElementById('taqwa-splash')) {
      document.documentElement.style.backgroundColor = color;
      document.body.style.backgroundColor = color;
    }
  }

  // ── The iPhone's screen ────────────────────────────────────────────────

  var isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPadOS calls itself a Mac; only the iPad has touch.
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // 1. Flutter replaces the page's viewport tag with one that has no
  //    viewport-fit=cover, and iOS then stops the page short of the bottom
  //    edge. Put it back at once, before the page is laid out again.
  function coverScreen() {
    var tag = document.querySelector('meta[name="viewport"]');
    if (tag && tag.content.indexOf('viewport-fit') < 0) {
      tag.content += ', viewport-fit=cover';
    }
  }

  new MutationObserver(function () {
    if (isApple) coverScreen();
    paintTop();
  }).observe(document.head, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['content'],
  });

  // 2. The space under the page's last button, for the app to keep clear
  //    (WebBridge.safeBottom): Flutter does not read it itself.
  var probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;' +
    'pointer-events:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)';
  document.documentElement.appendChild(probe);
  window.taqwaSafeArea = function (edge) {
    var css = getComputedStyle(probe);
    return parseFloat(edge === 'top' ? css.paddingTop : css.paddingBottom) || 0;
  };

  if (isApple) keepWholeScreen();

  function keepWholeScreen() {
    // 3. An iPhone draws at three pixels to the point, and this app redraws
    //    the whole screen for each frame. Two are as sharp to the eye here,
    //    and less than half the work.
    try {
      var own = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      var real = own && own.get ? own.get.bind(window) : null;
      if (real && real() > 2) {
        Object.defineProperty(window, 'devicePixelRatio', {
          configurable: true,
          get: function () { return Math.min(real(), 2); },
        });
      }
    } catch (_) { /* As sharp as the phone likes, then. */ }

    // 4. After the keyboard, a call or a long stay in the background, iOS
    //    can leave the page pushed up (its top cut off) or shorter than the
    //    screen (a band under it) until it is measured again.
    var tallest = {};
    var timers = [];
    var measuring = false;

    function writing() {
      var el = document.activeElement;
      return !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName);
    }

    function settle() {
      if (writing()) return;
      var view = window.visualViewport;
      if (view && view.scale > 1.01) return; // he is zooming in
      var root = document.documentElement;
      if (window.scrollY || root.scrollTop || document.body.scrollTop ||
          (view && view.offsetTop > 0)) {
        root.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0, 0);
      }
      var w = window.innerWidth;
      var h = window.innerHeight;
      if (!(tallest[w] >= h)) tallest[w] = h;
      var app = document.querySelector('flutter-view');
      if (app && navigator.standalone && h < tallest[w] - 4) {
        app.style.display = 'none';
        void app.offsetHeight;
        app.style.display = '';
      }
      // Flutter measures the page only when it hears this.
      measuring = true;
      if (view) view.dispatchEvent(new Event('resize'));
      measuring = false;
      window.dispatchEvent(new Event('taqwa-screen'));
    }

    function settleSoon() {
      timers.forEach(clearTimeout);
      // iOS finishes its own animations at its own pace.
      timers = [60, 220, 500, 1000].map(function (ms) { return setTimeout(settle, ms); });
    }

    document.addEventListener('focusout', settleSoon);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') settleSoon();
    });
    window.addEventListener('pageshow', settleSoon);
    window.addEventListener('orientationchange', settleSoon);
    window.addEventListener('scroll', settleSoon, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        if (!measuring) settleSoon();
      });
      window.visualViewport.addEventListener('scroll', settleSoon);
    }
    window.addEventListener('flutter-first-frame', settleSoon, { once: true });
  }

  window.addEventListener('flutter-first-frame', function () {
    var splash = document.getElementById('taqwa-splash');
    if (splash) splash.remove();
    paintTop();
  }, { once: true });

  _flutter.loader.load();
})();
