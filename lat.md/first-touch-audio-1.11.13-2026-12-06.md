# 첫 터치와 배경 음악 복구

소리가 켜진 수첩에서 첫 곡 요청 한 건을 실패시키면 오디오가 시작되어도 음악은 비었다. 1.11.12에서는 다음 일반 터치가 오디오 재개만 요청했고, 곡은 화면을 바꾸면서 다시 받았다. 실기기 제보의 원인은 확인하지 못했다.

- `js/audio.js`는 브라우저가 허용한 입력을 받고 `AudioContext`가 `running`이 되면 현재 화면 곡을 받는다. 실행이 늦어지면 오디오 상태가 바뀔 때 이어 간다.
- 음악 요청이나 디코드가 실패하면 같은 화면의 다음 허용 입력에서 다시 받는다. 요청과 디코드가 진행 중이면 기다리고, 화면을 떠난 곡이 늦게 오거나 실패해도 현재 화면에 적용하지 않는다.
- 필드에서 화면을 내렸다 돌아오면 남겨 둔 버퍼의 위치에서 이어 튼다. 소리 끄기, 잠금, 놀이 한도로 쉬기는 기존 `soundOn()`과 음악 정지 경로를 따른다.

`.test/first-touch-audio/browser.py`는 로컬 시험 수첩으로 390×844와 768×1024 WebKit에서 터치 전후의 곡, 컨텍스트 상태, 시간과 음악 샘플을 기록한다. 숨김과 소리 재개 지연은 시험에서 재현한다. iOS에서 실제 입력이 필요하다는 기준은 Apple 문서를 따른다. [Safari Web Audio 안내](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/Using_HTML5_Audio_Video/PlayingandSynthesizingSounds/PlayingandSynthesizingSounds.html)
