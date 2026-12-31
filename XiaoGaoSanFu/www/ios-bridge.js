/* ============================================================
 * ios-bridge.js  ——  iOS 侧把 5 个 Android 原生桥补回同名的 JS 对象
 *
 * 原理：WKWebView 的 prompt() 是同步的，原生在
 *   webView(_:runJavaScriptTextInputPanelWithPrompt:...)
 * 里同步返回结果，所以下面所有 API 都能保持 Android 上的
 * 「调用即返回」语义，app.js / notice.js / lan.js / reader.js
 * 一行代码都不用改。
 *
 * 注入时机：WKUserScript 的 atDocumentStart，早于 app.js。
 * ============================================================ */
(function () {
  'use strict';
  if (window.__IOSBRIDGE__) return;
  window.__IOSBRIDGE__ = true;

  function call(cmd, args) {
    var payload;
    try { payload = JSON.stringify(args || []); } catch (e) { payload = '[]'; }
    try {
      var r = window.prompt('__IOSBRIDGE__' + cmd + '\u001f' + payload, '');
      return r === null || r === undefined ? '' : String(r);
    } catch (e) {
      return '';
    }
  }

  window.AndroidFile = {
    saveText: function (name, text) { return call('AndroidFile.saveText', [name, text]) === '1'; },
    saveTextOverwrite: function (name, text) { return call('AndroidFile.saveTextOverwrite', [name, text]) === '1'; },
    readText: function (p) { return call('AndroidFile.readText', [p]); },
    saveBytes: function (name, b64) { return call('AndroidFile.saveBytes', [name, b64]) === '1'; },
    saveBgColor: function (c) { return call('AndroidFile.saveBgColor', [c]); },
    listBackups: function () { return call('AndroidFile.listBackups', []) || '[]'; }
  };

  window.AndroidTTS = {
    available: function () { return call('AndroidTTS.available', []) === '1'; },
    speak: function (text, rate) { return call('AndroidTTS.speak', [text, rate == null ? 1 : rate]); },
    stop: function () { return call('AndroidTTS.stop', []); },
    setStatusBar: function (colorInt, light) { return call('AndroidTTS.setStatusBar', [colorInt, light ? 1 : 0]); }
  };

  window.AndroidPdf = {
    available: function () { return call('AndroidPdf.available', []) === '1'; },
    root: function () { return call('AndroidPdf.root', []); },
    readBase64: function (rel) { return call('AndroidPdf.readBase64', [rel]); },
    sizeOf: function (rel) { return parseInt(call('AndroidPdf.sizeOf', [rel]) || '0', 10); },
    back: function () { return call('AndroidPdf.back', []); },
    copyText: function (t) { return call('AndroidPdf.copyText', [t]); }
  };

  window.AndroidLan = {
    devId: function () { return call('AndroidLan.devId', []); },
    regRead: function () { return call('AndroidLan.regRead', []); },
    regWrite: function (s) { return call('AndroidLan.regWrite', [s]) === '1'; },
    info: function () { return call('AndroidLan.info', []) || '{}'; },
    start: function () { return call('AndroidLan.start', []); },
    stop: function () { return call('AndroidLan.stop', []); },
    setGroup: function (s) { return call('AndroidLan.setGroup', [s]); },
    setDevName: function (s) { return call('AndroidLan.setDevName', [s]); },
    peers: function () { return call('AndroidLan.peers', []) || '[]'; },
    entries: function () { return call('AndroidLan.entries', []) || '[]'; },
    publish: function (s) { return call('AndroidLan.publish', [s]); },
    collect: function () { return call('AndroidLan.collect', []); },
    addPeer: function (ip, port, name) { return call('AndroidLan.addPeer', [ip, port, name]); },
    dropPeers: function () { return call('AndroidLan.dropPeers', []); }
  };

  window.AndroidHttp = {
    postStart: function (url, auth, body) { return call('AndroidHttp.postStart', [url, auth, body]); },
    poll: function () { return call('AndroidHttp.poll', []); }
  };
})();
