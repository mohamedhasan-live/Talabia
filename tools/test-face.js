'use strict';
/*
 * 1.7.437: the face library (app/vendor/face, @vladmandic/face-api 1.7.15, MIT) loads on the app's page under its CSP with no
 * network, its three models load from the bundled weights, a picture with no face gives no print, and the page's camera
 * permission stays camera-only (the microphone is refused).
 *   node tools/test-face.js
 */
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const r = JSON.parse(await ev(`(async function(){ var o={}; try{ await hrfpLib(); o.lib=!!window.faceapi;
      o.nets=faceapi.nets.tinyFaceDetector.isLoaded&&faceapi.nets.faceLandmark68TinyNet.isLoaded&&faceapi.nets.faceRecognitionNet.isLoaded;
      var c=document.createElement("canvas"); c.width=320; c.height=240; var x=c.getContext("2d"); x.fillStyle="#888"; x.fillRect(0,0,320,240); o.blank=await hrfpDescribe(c);
      o.dist=hrfpDist([0,0,0],[0,3,4]); }catch(e){ o.err=String(e&&e.message||e) }
    try{ var s=await navigator.mediaDevices.getUserMedia({audio:true}); s.getTracks().forEach(function(t){ t.stop() }); o.mic="granted" }catch(e){ o.mic=e.name }
    return JSON.stringify(o) })()`));
  check('the face library and its three models load on the page under its CSP', r.lib && r.nets && !r.err, JSON.stringify(r));
  check('a picture with no face gives no print', r.blank === null, JSON.stringify(r));
  check('distance between prints is the usual straight-line one', r.dist === 5, JSON.stringify(r));
  check('the microphone stays refused', r.mic === 'NotAllowedError', JSON.stringify(r));
});
