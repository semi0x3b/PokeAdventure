# 폴짝 달리기 그림 생성 요청

2026-12-15, Codex 내장 `image_gen` 사용. 별도 유료 API·추가 패키지 설치 없이 생성했다. 마을당 원화 한 장(길 + 장애물 세 개)과 공통 아이콘 한 장, 총 26장이다. 원화는 `/Users/semi/workspace/_reports/pokeadventure-jump-facemask-2026-12-15/art/source/`에 보관했다.

그림체 참고: `img/yard/tileset-nature.png`, `tileset-floor.png`, 24개 `board-<마을>.png`, 14개 `props-<마을>.png`를 나란히 열어 보았다. 참고 몽타주는 보고 폴더의 `reference-villages.png`이다. 참고 타일의 픽셀을 결과물에 복사하지 않았다.

공통 요청(아래 마을별 문장을 뒤에 붙여 호출):

```text
Create ONE original pixel-art production atlas for a friendly children's top-down 3/4-view game. Match the visible reference montage's matching village palette, and its chunky 16px game art. Original art only: do not copy existing tiles, characters or logos. Flat hard pixels with one logical pixel dark plum #2b1d2e outline, 2-3 flat tones per material; NO gradients, noise, antialiasing, cast shadows, text, labels, grids, borders around cells, faces or living creatures. Canvas 1536x1024. TOP HALF is three equal 512x512 cells, solid pure magenta #ff00ff backdrop, ONE cutout object per cell centered. Use coarse pixel blocks, logical body width exactly 16 pixels; low bodies height 10 pixels, tall body height 18 pixels, tall clearly 1.8 times low. Bodies should occupy about half the cell width. Bottom align all objects inside their cells with generous empty margins. BOTTOM HALF is a single opaque ground strip filling x=0..1535 and y=512..1023: uninterrupted surface spanning the full width, top and bottom narrow 4-of-48-pixel borders, middle 40-of-48-pixel calm low-contrast walking surface. Ground is horizontally seamless at left and right. No large vertical bars, keep small decorations sparse. No objects on the bottom ground strip. Background of TOP HALF only is magenta.
```

`snow`

```text
Village snow, 눈의 마을. TOP objects left to right: LOW snowball; LOW rounded ice block; TALL two stacked snowballs. BOTTOM ground: packed pale blue snow path with white banks. Palette icy cyan, cool white, dark lavender.
```

`forest`

```text
Village forest, 숲 마을. TOP objects left to right: LOW fallen horizontal log; LOW red mushroom with white spots; TALL tree stump. BOTTOM ground: warm ochre forest dirt path with mossy green banks. Palette muted moss green, warm brown, cream and red.
```

`sea`

```text
Village sea, 바다 마을. TOP objects left to right: LOW scallop seashell; LOW pink life ring; TALL small sandcastle. BOTTOM ground: wet pale golden sand path with narrow blue-edged sandy banks. Palette pale golden sand, turquoise water, warm coral.
```

`doll`

```text
Village doll, 인형 마을. TOP objects left to right: LOW two small wooden blocks together; LOW colorful toy ball; TALL gift box with ribbon. BOTTOM ground: pale rose carpet path with stitched darker pink borders. Palette soft rose, pale cream, warm wood, coral.
```

`robot`

```text
Village robot, 로봇 마을. TOP objects left to right: LOW flat cogwheel; LOW large hexagonal nut; TALL green cylindrical drum. BOTTOM ground: light gray metal panel walkway with narrow riveted rails. Palette soft cool gray, muted green, plum.
```

`car`

```text
Village car, 자동차 마을. TOP objects left to right: LOW one horizontal black tire; LOW low rounded orange traffic cone; TALL stack of three tires. BOTTOM ground: warm medium gray asphalt path with a single subtle cream dashed centerline and narrow curbs. Palette warm gray, muted orange, dark charcoal.
```

`dino`

```text
Village dino, 공룡 마을. TOP objects left to right: LOW large old rounded bone; LOW spotted dinosaur egg; TALL round boulder. BOTTOM ground: light ochre earth path with subtle small rounded footprints and grassy banks. Palette ochre, moss green, ivory, brown.
```

`sweets`

```text
Village sweets, 과자 마을. TOP objects left to right: LOW chocolate chip cookie; LOW wrapped pink candy; TALL pink frosted cupcake. BOTTOM ground: pale biscuit path with small low-contrast baked dots and biscuit rim. Palette biscuit tan, cocoa, pink icing.
```

`cherry`

```text
Village cherry, 벚꽃 마을. TOP objects left to right: LOW pink petal pile; LOW small rounded stone; TALL stone garden lantern. BOTTOM ground: pale gray-pink paved path with tiny scattered petals and rounded stone edging. Palette warm gray, muted blush pink, plum.
```

`space`

```text
Village space, 우주 마을. TOP objects left to right: LOW small meteorite; LOW rounded yellow star fragment; TALL small satellite dish on stand. BOTTOM ground: pale lunar dust path with subtle tiny crater flecks and stone rim. Palette pale gray, charcoal, warm yellow.
```

`gem`

```text
Village gem, 보석 동굴. TOP objects left to right: LOW cyan gem fragment; LOW rock with gold ore; TALL rounded purple crystal column. BOTTOM ground: muted dark lavender cave stone path with sparse small low-contrast facets. Palette dark purple cave stone, bright lavender, teal.
```

`desert`

```text
Village desert, 사막 마을. TOP objects left to right: LOW round dry twig bush; LOW flat rounded stone; TALL round cactus without any spines. BOTTOM ground: firm pale sand path with subtle ripples and slightly darker rim. Palette pale golden sand, brown, sage green.
```

`autumn`

```text
Village autumn, 단풍 마을. TOP objects left to right: LOW fallen leaf pile; LOW round orange pumpkin; TALL small upright straw bale. BOTTOM ground: light brown earth path with sparse low-contrast fallen leaves and amber banks. Palette amber, russet, golden brown.
```

`flower`

```text
Village flower, 꽃밭 마을. TOP objects left to right: LOW low flowerpot with one flower; LOW small watering can; TALL white flower garden fence. BOTTOM ground: pale tan stepping-stone path with moss in faint joints and grassy edges. Palette light sand stone, moss green, coral petals.
```

`pond`

```text
Village pond, 연못 마을. TOP objects left to right: LOW pile of rounded pebbles; LOW short horizontal log; TALL bound bundle of rounded reeds. BOTTOM ground: warm light brown horizontal wooden plank walkway with muted edge rails. Palette warm brown wood, moss green, warm gray.
```

`harbor`

```text
Village harbor, 작은 항구. TOP objects left to right: LOW coiled rope; LOW small red and cream buoy; TALL wooden barrel. BOTTOM ground: warm light honey dock planks with subtle grain and narrow edges. Palette honey wood, muted teal, coral red.
```

`train`

```text
Village train, 기차 마을. TOP objects left to right: LOW small travel suitcase; LOW low rounded orange safety cone; TALL stack of two travel bags. BOTTOM ground: light golden stone station platform with subtle staggered joints. Palette golden stone, russet red, muted teal.
```

`cloud`

```text
Village cloud, 구름 마을. TOP objects left to right: LOW small cloud puff; LOW rounded yellow star; TALL large cloud puff mound. BOTTOM ground: pale lavender-white solid cloud path with scalloped fluffy edges. Palette cool white, lavender, warm pale yellow.
```

`picnic`

```text
Village picnic, 피크닉 마을. TOP objects left to right: LOW picnic basket; LOW red and blue toy ball; TALL small blue cooler box. BOTTOM ground: light tan earth path between narrow grassy green banks. Palette moss green, light tan, muted coral and blue.
```

`treehouse`

```text
Village treehouse, 나무집 마을. TOP objects left to right: LOW pile of two acorns; LOW short horizontal log; TALL wooden crate. BOTTOM ground: light forest earth path with narrow mossy banks. Palette brown wood, moss green, warm tan.
```

`coral`

```text
Village coral, 산호 해변. TOP objects left to right: LOW scallop shell; LOW rounded orange starfish; TALL small rounded branching coral. BOTTOM ground: pale golden beach sand path with narrow muted coral edge. Palette golden sand, peach, coral rose.
```

`hotSpring`

```text
Village hotSpring, 온천 마을. TOP objects left to right: LOW shallow wooden wash tub; LOW pile of smooth pebbles; TALL stack of three rounded spa stones. BOTTOM ground: light warm gray pebbled walkway with faint stones and rim. Palette muted moss green, honey wood, warm gray.
```

`lantern`

```text
Village lantern, 등불 마을. TOP objects left to right: LOW small closed lantern with warm yellow panes no visible flame; LOW round stone; TALL tall stone garden lantern. BOTTOM ground: light muted gray-pink stone walkway with subtle staggered joints. Palette gray pink, warm gold, plum.
```

`observatory`

```text
Village observatory, 별빛 전망대. TOP objects left to right: LOW rounded yellow star fragment; LOW small blue glass marble; TALL blue and green globe on short stand. BOTTOM ground: light lavender stone walkway with tiny quiet star flecks. Palette lavender gray, muted blue, warm gold.
```

풀밭 마당은 첫 요청으로, 1536×1024 상단에 통나무·덤불·울타리, 하단 가운데에 풀 가장자리 흙길을 요구했다. 첫 원화에서 실제 길이 하단 오른쪽에 나와 해당 불투명 영역을 추출했다. 색·시점·테두리·금지 대상은 위 공통 요청과 같다.

공통 아이콘 요청:

```text
Create an original pixel-art sprite atlas with TWO separate icons for a friendly children's 3/4 top-down game, canvas 1024x512, two equal 512x512 cells. Transparent background with actual alpha. Each icon centered inside its cell with generous margins. LEFT icon: a short wooden pole holding a small dark plum and cream CHECKERBOARD finish flag, pole base centered below the icon, no letters and no ground or shadow. RIGHT icon: one low horizontal wooden log at bottom and a bold blue curved arch arrow jumping from left to right OVER the log; the arrow travels upward, over the log, and down-right, unambiguously shows jumping over. No creatures, faces or text. Style: coarse pixel art, each cell represents 32x32 logical pixels expanded16x. Body within 26x28 logical pixels. 1 logical pixel dark plum #2b1d2e outline, 2-3 flat shades per color, warm brown wood and medium blue arrow, cream white checkerboard. Hard square pixels, no gradients, antialiasing, blur, logos, letters, shadows, extra objects. This is a sprite sheet for a game, designed to remain legible when reduced to actual 32x32 pixels.
```

변환: 기존 `tools/pixel-props.py`·`pixel-board.py`의 블록 최빈색 방식으로 각 영역의 대표색을 선택했다. 낮은 몸통은 11도트, 높은 몸통은 18도트로 정리했고, 가로는 14~18도트 안에서 비율을 맞췄다. 경계 알파는 0/255로 고정하고 1도트 자주색 테두리를 복구했다. 길의 위·아래 가장자리는 각 4도트, 가운데는 40도트이고 양 끝 열의 색을 같게 정리했다. 단풍 짚단과 별빛 전망대 별은 바닥 대비를 위해 색 밝기를 조정했다.
