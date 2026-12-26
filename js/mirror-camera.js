// 앞 카메라 거울: 양치하기(js/brush.js)와 몸 놀이(js/move-play.js)가 같이 쓴다. 카메라를 켜고 끄는 곳은 여기뿐이다.
// 영상은 넘겨받은 <video> 에만 보인다. 담거나 저장하거나 보내지 않고, 소리(마이크)는 요청하지 않는다.
(function (global) {
  'use strict';
  function create(video) {
    let stream = null, asking = 0;
    function stop() {
      asking++;
      for (const track of stream?.getTracks() || []) track.stop();
      stream = null;
      video.srcObject = null;
      video.hidden = true;
    }
    // 'on'·'refused'(거절했거나 카메라 없음)·'stale'. 허락 창이 떠 있는 사이 stop 을 불렀으면 늦게 온 카메라도 바로 끈다.
    async function start() {
      const request = ++asking;
      let opened = null;
      try { opened = await global.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); }
      catch { return request === asking ? 'refused' : 'stale'; }
      if (request !== asking) { for (const track of opened.getTracks()) track.stop(); return 'stale'; }
      stream = opened;
      video.srcObject = opened;
      video.hidden = false;
      video.play?.()?.catch?.(() => {});
      return 'on';
    }
    return { start, stop, on: () => Boolean(stream) };
  }
  global.MirrorCamera = Object.freeze({ create });
})(window);
