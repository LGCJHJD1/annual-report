<script lang="ts">
  import Cover from './Cover.svelte'
  import {
    formatDuration,
    formatDurationShort,
    formatPlays,
    type RankItem,
    type SeasonKey
  } from '../../report/derive.ts'

  let {
    season,
    active,
    year,
    track,
    playsKnown
  }: {
    season: SeasonKey
    active: boolean
    year: number
    track: RankItem | null
    playsKnown: boolean
  } = $props()

  const INFO: Record<SeasonKey, {word: string; cn: string; chapter: string; mood: [string, string]}> = {
    spring: {word: '春天你喜欢', cn: '春天', chapter: 'CHAPTER 09', mood: ['🌱 春风路过你', '你也听完了整个春天']},
    summer: {word: '夏天你喜欢', cn: '夏天', chapter: 'CHAPTER 10', mood: ['🌞 夏天把日光拉长', '好让音乐多停留一会儿']},
    autumn: {word: '秋天你喜欢', cn: '秋天', chapter: 'CHAPTER 11', mood: ['🍂 秋日渐短', '音乐的故事却越来越长']},
    winter: {word: '冬天你喜欢', cn: '冬天', chapter: 'CHAPTER 12', mood: ['⛄ 冬天越冷', '你和音乐靠得越近']}
  }

  const info = $derived(INFO[season])
  const wordFirst = $derived(info.word.slice(0, 1))
  const wordRest = $derived(info.word.slice(1))

  const particles = Array.from({length: 24}, (_, index) => ({
    left: (index * 37 + 7) % 96,
    top: (index * 53 + 11) % 76,
    size: 4 + ((index * 7) % 8),
    delay: ((index * 13) % 70) / 10,
    duration: 5 + ((index * 5) % 8),
    rotate: (index * 47) % 360
  }))

  const blades = Array.from({length: 38}, (_, index) => ({
    left: (index * 29 + 3) % 100,
    height: 16 + ((index * 17) % 36),
    rotate: -22 + ((index * 13) % 44),
    delay: ((index * 7) % 30) / 10,
    tone: index % 3
  }))

  const flowers = Array.from({length: 10}, (_, index) => ({
    left: 3 + ((index * 11) % 46),
    bottom: 5 + ((index * 7) % 14),
    scale: 0.65 + ((index * 3) % 5) / 10,
    color: ['#fff7ae', '#ffd6e7', '#ffffff', '#ffb3c7', '#ffe066'][index % 5]
  }))

  const blooms = Array.from({length: 10}, (_, index) => ({
    left: 12 + ((index * 23) % 74),
    top: 10 + ((index * 17) % 52),
    size: 2.4 + ((index * 3) % 3) * 0.7
  }))

  const berries = Array.from({length: 8}, (_, index) => ({
    left: 14 + ((index * 29) % 70),
    top: 16 + ((index * 19) % 46)
  }))

  const fallingLeaves = Array.from({length: 9}, (_, index) => ({
    left: 4 + ((index * 13) % 48),
    top: 8 + ((index * 23) % 46),
    delay: ((index * 9) % 40) / 10,
    duration: 5 + ((index * 3) % 5),
    rotate: (index * 41) % 360
  }))

  function trackMetric(item: RankItem): string {
    if (playsKnown && item.plays > 0) {
      return `播放 ${formatPlays(item.plays)} 次 · ${formatDurationShort(item.durationMs)}`
    }
    return `累计 ${formatDuration(item.durationMs)}`
  }
</script>

<section class={`slide season-slide season-${season} ${active ? 'active' : ''}`}>
  <div class="scene" aria-hidden="true">
    <span class="sun"></span>
    <span class="cloud cloud-1"></span>
    <span class="cloud cloud-2"></span>
    <span class="cloud cloud-3"></span>

    {#if season === 'autumn'}
      <span class="bird bird-1"></span>
      <span class="bird bird-2"></span>
      <span class="bird bird-3"></span>
    {:else if season === 'summer'}
      <span class="bird bird-1"></span>
      <span class="bird bird-2"></span>
    {:else if season === 'spring'}
      <span class="butterfly">
        <span class="wing wing-left"></span>
        <span class="wing wing-right"></span>
        <span class="body"></span>
      </span>
    {/if}

    <div class="hill hill-back"></div>
    <div class="hill hill-front"></div>

    {#if season === 'winter'}
      <div class="pine pine-1"><span class="layer l1"></span><span class="layer l2"></span><span class="layer l3"></span><span class="pine-trunk"></span></div>
      <div class="pine pine-2"><span class="layer l1"></span><span class="layer l2"></span><span class="layer l3"></span><span class="pine-trunk"></span></div>
      <div class="pine pine-3"><span class="layer l1"></span><span class="layer l2"></span><span class="layer l3"></span><span class="pine-trunk"></span></div>
      <div class="snowman">
        <span class="sm-body"></span>
        <span class="sm-head"></span>
        <span class="sm-hat"></span>
      </div>
      <div class="snow-mound"></div>
    {:else}
      <div class={`tree tree-${season}`}>
        <span class="tree-shadow"></span>
        <span class="trunk"></span>
        <span class="branch branch-a"></span>
        <span class="branch branch-b"></span>
        <span class="blob b1"></span>
        <span class="blob b2"></span>
        <span class="blob b3"></span>
        <span class="blob b4"></span>
        <span class="blob b5"></span>
        <span class="blob b6"></span>
        {#if season === 'spring'}
          {#each blooms as bloom, index (index)}
            <span class="bloom" style={`left:${bloom.left}%; top:${bloom.top}%; width:${bloom.size * 3}px; height:${bloom.size * 3}px;`}></span>
          {/each}
        {:else if season === 'summer'}
          {#each berries as berry, index (index)}
            <span class="berry" style={`left:${berry.left}%; top:${berry.top}%;`}></span>
          {/each}
        {:else}
          {#each fallingLeaves as leaf, index (index)}
            <span class="falling-leaf" style={`left:${leaf.left}%; top:${leaf.top}%; animation-delay:-${leaf.delay}s; animation-duration:${leaf.duration}s; rotate:${leaf.rotate}deg;`}></span>
          {/each}
        {/if}
      </div>
      <div class="grass-band">
        {#each blades as blade, index (index)}
          <span
            class="blade"
            data-tone={blade.tone}
            style={`left:${blade.left}%; height:${blade.height}px; transform:rotate(${blade.rotate}deg); animation-delay:-${blade.delay}s;`}
          ></span>
        {/each}
        {#each flowers as flower, index (index)}
          <span
            class="flower"
            style={`left:${flower.left}%; bottom:${flower.bottom}%; scale:${flower.scale}; --fc:${flower.color};`}
          ></span>
        {/each}
      </div>
    {/if}

    {#each particles as particle, index (index)}
      <span
        class="particle"
        style={`left:${particle.left}%; top:${particle.top}%; width:${particle.size}px; height:${particle.size}px; animation-delay:-${particle.delay}s; animation-duration:${particle.duration}s; rotate:${particle.rotate}deg;`}
      ></span>
    {/each}
  </div>

  <div class="season-content">
    <div class="season-copy">
      <p class="season-small s-reveal">{info.chapter} · BILIMUSIC · {year} 四季听歌</p>
      <h2 class="season-head s-reveal s-d1"><span class="season-word">{wordFirst}</span>{wordRest}</h2>
      {#if track}
        <p class="season-song s-reveal s-d1">《{track.label}》</p>
        <p class="season-meta s-reveal s-d2">{trackMetric(track)} · 陪你走过{info.cn}</p>
      {:else}
        <p class="season-song s-reveal s-d1">这一季还没有留下记录</p>
        <p class="season-meta s-reveal s-d2">去听几首歌，让{info.cn}重新有声音</p>
      {/if}
      <div class="season-mood s-reveal s-d3">
        <p>{info.mood[0]}</p>
        <p>{info.mood[1]}</p>
      </div>
    </div>

    <div class="season-foot s-reveal s-d4">
      {#if track}
        <div class="season-art"><Cover seed={track.id + track.label} glyph={track.label} caption={track.label} src={track.artworkUrl} artworkRef={track.artworkRef} /></div>
      {/if}
      <span class="season-foot-label">年度单曲 · {year}</span>
    </div>
  </div>
</section>

<style>
  .season-slide {
    --ink: #10231c;
    --accent: #0f766e;
    --muted-ink: rgba(16, 35, 28, 0.68);
    position: relative;
    min-height: 100vh;
    min-height: 100dvh;
    scroll-snap-align: start;
    scroll-snap-stop: always;
    overflow: hidden;
    display: flex;
    color: var(--ink);
    font-family: 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  }
  .season-spring {
    --ink: #0b3a2c;
    --accent: #0f766e;
    --muted-ink: rgba(11, 58, 44, 0.68);
    background: linear-gradient(180deg, #a9ebff 0%, #c8f5ea 34%, #a4ecc0 66%, #c8f48b 100%);
  }
  .season-summer {
    --ink: #4a0d26;
    --accent: #be123c;
    --muted-ink: rgba(74, 13, 38, 0.68);
    background: linear-gradient(180deg, #ffd3e5 0%, #ffb2e2 36%, #ffa6c8 64%, #ffbe8b 100%);
  }
  .season-autumn {
    --ink: #4d2200;
    --accent: #b45309;
    --muted-ink: rgba(77, 34, 0, 0.68);
    background: linear-gradient(180deg, #c7b1e4 0%, #f9c978 28%, #ffb54d 62%, #ff9336 100%);
  }
  .season-winter {
    --ink: #13306b;
    --accent: #1d4ed8;
    --muted-ink: rgba(19, 48, 107, 0.68);
    background: linear-gradient(180deg, #b4dcff 0%, #8fc0ff 38%, #97adff 72%, #b0beff 100%);
  }

  .scene {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  /* 天空元素 */
  .sun {
    position: absolute;
    top: 9%;
    right: 16%;
    width: clamp(86px, 18vw, 150px);
    aspect-ratio: 1;
    border-radius: 50%;
    background: radial-gradient(circle, #ffffff 0%, rgba(255, 255, 255, 0.88) 34%, rgba(255, 255, 255, 0) 72%);
    filter: drop-shadow(0 0 32px rgba(255, 255, 255, 0.7));
    animation: sun-pulse 7s ease-in-out infinite alternate;
  }
  .season-autumn .sun {
    top: 15%;
    right: 18%;
    background: radial-gradient(circle, #fffbe6 0%, rgba(255, 233, 168, 0.9) 36%, rgba(255, 233, 168, 0) 72%);
  }
  .season-winter .sun {
    top: 11%;
    right: 14%;
    background: radial-gradient(circle, #ffffff 0%, rgba(255, 255, 255, 0.7) 38%, rgba(255, 255, 255, 0) 72%);
  }
  @keyframes sun-pulse {
    from { scale: 0.96; opacity: 0.88; }
    to { scale: 1.05; opacity: 1; }
  }

  .cloud {
    position: absolute;
    height: 26px;
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.55);
    z-index: 1;
    animation: cloud-drift 20s ease-in-out infinite alternate;
  }
  .cloud::before,
  .cloud::after {
    content: '';
    position: absolute;
    border-radius: 50%;
    background: inherit;
  }
  .cloud::before {
    width: 42%;
    aspect-ratio: 1;
    left: 14%;
    top: -52%;
  }
  .cloud::after {
    width: 30%;
    aspect-ratio: 1;
    right: 14%;
    top: -34%;
  }
  .cloud-1 { width: 118px; top: 13%; left: 8%; }
  .cloud-2 { width: 86px; top: 21%; left: 46%; opacity: 0.7; animation-delay: -7s; }
  .cloud-3 { width: 140px; top: 8%; right: 4%; opacity: 0.5; animation-delay: -13s; }
  .season-winter .cloud { background: rgba(255, 255, 255, 0.68); }
  @keyframes cloud-drift {
    from { transform: translateX(-10px); }
    to { transform: translateX(18px); }
  }

  .bird {
    position: absolute;
    top: 22%;
    left: 42%;
    width: 18px;
    height: 9px;
    border-top: 2px solid rgba(40, 30, 50, 0.55);
    border-radius: 50%;
    z-index: 1;
    transform: rotate(-8deg);
  }
  .bird::after {
    content: '';
    position: absolute;
    left: 15px;
    top: -2px;
    width: 18px;
    height: 9px;
    border-top: 2px solid rgba(40, 30, 50, 0.55);
    border-radius: 50%;
    transform: rotate(12deg);
  }
  .bird-1 { left: 44%; top: 20%; }
  .bird-2 { left: 53%; top: 25%; scale: 0.72; }
  .bird-3 { left: 38%; top: 16%; scale: 0.58; }
  .season-autumn .bird { border-color: rgba(70, 30, 0, 0.55); }

  /* 山丘与草地 */
  .hill {
    position: absolute;
    border-radius: 50% 50% 0 0;
    z-index: 2;
  }
  .hill-back {
    left: -18%;
    bottom: -8%;
    width: 88%;
    height: 34%;
    background: rgba(255, 255, 255, 0.34);
  }
  .hill-front {
    right: -16%;
    bottom: -10%;
    width: 112%;
    height: 29%;
    background: rgba(255, 255, 255, 0.28);
  }
  .season-spring .hill-back { background: #8fdc9a; }
  .season-spring .hill-front { background: #6cc97d; }
  .season-summer .hill-back { background: #7ed07e; }
  .season-summer .hill-front { background: #4eb85f; }
  .season-autumn .hill-back { background: #ffcb6b; }
  .season-autumn .hill-front { background: #f59f3a; }
  .season-winter .hill-back { background: #dcecff; }
  .season-winter .hill-front { background: #f4f9ff; }

  /* 树 */
  .tree {
    position: absolute;
    right: 3%;
    bottom: 8%;
    width: 46%;
    max-width: 390px;
    height: 68%;
    z-index: 3;
  }
  .tree-shadow {
    position: absolute;
    left: 16%;
    right: 0;
    bottom: -2%;
    height: 9%;
    border-radius: 50%;
    background: rgba(20, 50, 30, 0.18);
    filter: blur(6px);
  }
  .trunk {
    position: absolute;
    left: 46%;
    bottom: 0;
    width: 11%;
    height: 56%;
    border-radius: 45% 45% 22% 22% / 18% 18% 8% 8%;
    background: linear-gradient(90deg, #4b2b15, #7a4c27 48%, #3a2010);
    z-index: 1;
  }
  .branch {
    position: absolute;
    height: 8%;
    border-radius: 99px;
    background: #5b351a;
    z-index: 1;
    transform-origin: left center;
  }
  .branch-a { left: 48%; bottom: 44%; width: 30%; rotate: -24deg; }
  .branch-b { left: 28%; bottom: 42%; width: 28%; rotate: 205deg; }
  .blob {
    position: absolute;
    border-radius: 50%;
    z-index: 2;
    box-shadow: inset -12px -16px 26px rgba(0, 0, 0, 0.12);
  }
  .tree-spring .blob {
    background: radial-gradient(circle at 34% 30%, #fff3f8 0%, #ffc6dd 46%, #f78fb8 100%);
  }
  .tree-spring .b1 { width: 44%; height: 34%; left: 22%; top: 4%; }
  .tree-spring .b2 { width: 40%; height: 32%; left: 42%; top: 0%; }
  .tree-spring .b3 { width: 38%; height: 30%; left: 8%; top: 18%; }
  .tree-spring .b4 { width: 44%; height: 32%; left: 34%; top: 20%; }
  .tree-spring .b5 { width: 32%; height: 27%; left: 58%; top: 16%; }
  .tree-spring .b6 { width: 30%; height: 25%; left: 28%; top: 34%; }
  .tree-summer .blob {
    background: radial-gradient(circle at 34% 28%, #8ee68f 0%, #49bf5e 48%, #2c9a48 100%);
  }
  .tree-summer .b1 { width: 48%; height: 36%; left: 12%; top: 2%; }
  .tree-summer .b2 { width: 46%; height: 36%; left: 38%; top: 0%; }
  .tree-summer .b3 { width: 42%; height: 34%; left: 0%; top: 16%; }
  .tree-summer .b4 { width: 48%; height: 34%; left: 32%; top: 18%; }
  .tree-summer .b5 { width: 36%; height: 32%; left: 64%; top: 10%; }
  .tree-summer .b6 { width: 40%; height: 30%; left: 18%; top: 32%; }
  .tree-autumn .blob {
    background: radial-gradient(circle at 34% 30%, #ffe082 0%, #ffa94d 46%, #f76707 100%);
  }
  .tree-autumn .b1 { width: 46%; height: 35%; left: 16%; top: 4%; }
  .tree-autumn .b2 { width: 44%; height: 35%; left: 40%; top: 0%; }
  .tree-autumn .b3 { width: 40%; height: 32%; left: 4%; top: 18%; }
  .tree-autumn .b4 { width: 46%; height: 33%; left: 32%; top: 20%; }
  .tree-autumn .b5 { width: 34%; height: 29%; left: 60%; top: 14%; }
  .tree-autumn .b6 { width: 34%; height: 28%; left: 24%; top: 34%; }

  .bloom,
  .berry {
    position: absolute;
    border-radius: 50%;
    z-index: 4;
  }
  .bloom {
    background: #fff9fd;
    box-shadow: 0 0 8px rgba(255, 255, 255, 0.8);
  }
  .berry {
    width: 7px;
    height: 7px;
    background: #ffd43b;
    box-shadow: 0 0 10px rgba(255, 212, 59, 0.7);
  }
  .falling-leaf {
    position: absolute;
    width: 14px;
    height: 8px;
    border-radius: 80% 0 80% 0;
    background: linear-gradient(135deg, #fff3bf, #ff922b);
    box-shadow: 0 0 10px rgba(255, 200, 120, 0.6);
    z-index: 5;
    animation: leaf-fall 6s linear infinite;
  }
  @keyframes leaf-fall {
    0% { translate: 0 -10px; opacity: 0; }
    20% { opacity: 0.9; }
    100% { translate: -34px 54px; opacity: 0.2; }
  }

  .butterfly {
    position: absolute;
    top: 28%;
    left: 53%;
    width: 70px;
    height: 54px;
    z-index: 5;
  }
  .butterfly .wing {
    position: absolute;
    top: 8px;
    width: 30px;
    height: 30px;
    border-radius: 90% 10% 90% 10%;
    background: radial-gradient(circle at 30% 30%, #ffffff 0%, #ffd6ea 58%, #ff9ecb 100%);
    box-shadow: 0 0 18px rgba(255, 255, 255, 0.9), inset 0 0 0 1px rgba(255, 255, 255, 0.7);
    animation: wing-flap 2.8s ease-in-out infinite alternate;
  }
  .butterfly .wing-left { left: 3px; transform-origin: right center; rotate: -18deg; }
  .butterfly .wing-right { right: 3px; transform-origin: left center; rotate: 18deg; scale: -1 1; animation-delay: -1.4s; }
  .butterfly .body {
    position: absolute;
    left: 50%;
    top: 15px;
    width: 3px;
    height: 22px;
    translate: -50% 0;
    border-radius: 99px;
    background: rgba(22, 101, 52, 0.75);
  }
  @keyframes wing-flap {
    from { transform: skewY(-6deg) scaleX(0.92); }
    to { transform: skewY(8deg) scaleX(1.05); }
  }

  .grass-band {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 17%;
    z-index: 4;
    pointer-events: none;
  }
  .blade {
    position: absolute;
    bottom: 0;
    width: 3px;
    border-radius: 99px 99px 0 0;
    transform-origin: bottom center;
    background: linear-gradient(180deg, #a9e36d, #3f9e52);
    opacity: 0.85;
    animation: blade-sway 3.6s ease-in-out infinite alternate;
  }
  .blade[data-tone='1'] { background: linear-gradient(180deg, #c9f08a, #59b363); opacity: 0.72; }
  .blade[data-tone='2'] { background: linear-gradient(180deg, #8edc88, #2e8b4c); opacity: 0.9; }
  .season-autumn .blade {
    width: 2px;
    background: linear-gradient(180deg, #ffe066, #b45309);
    opacity: 0.8;
  }
  .season-autumn .blade[data-tone='1'] { background: linear-gradient(180deg, #ffd43b, #d9480f); }
  .season-autumn .blade[data-tone='2'] { background: linear-gradient(180deg, #e8b44c, #8d4a00); }
  @keyframes blade-sway {
    from { rotate: -4deg; }
    to { rotate: 5deg; }
  }
  .flower {
    position: absolute;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--fc);
    z-index: 5;
    box-shadow:
      0 -7px 0 -1px var(--fc),
      0 7px 0 -1px var(--fc),
      -7px 0 0 -1px var(--fc),
      7px 0 0 -1px var(--fc),
      0 0 0 2px rgba(255, 255, 255, 0.4);
  }
  .season-summer .flower {
    box-shadow:
      0 -9px 0 -2px var(--fc),
      0 9px 0 -2px var(--fc),
      -9px 0 0 -2px var(--fc),
      9px 0 0 -2px var(--fc),
      0 0 0 2px rgba(255, 255, 255, 0.35);
  }

  /* 冬季松树与雪人 */
  .pine {
    position: absolute;
    bottom: 10%;
    width: 112px;
    height: 230px;
    z-index: 3;
  }
  .pine-1 { right: 7%; width: 150px; height: 300px; bottom: 8%; }
  .pine-2 { right: 28%; width: 108px; height: 220px; bottom: 11%; opacity: 0.92; }
  .pine-3 { right: 42%; width: 78px; height: 160px; bottom: 13%; opacity: 0.8; }
  .pine .layer {
    position: absolute;
    left: 50%;
    translate: -50% 0;
    background: linear-gradient(180deg, #3f7b66, #245445);
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }
  .pine .layer::before {
    content: '';
    position: absolute;
    top: 0;
    left: 50%;
    translate: -50% 0;
    width: 62%;
    height: 55%;
    background: rgba(255, 255, 255, 0.88);
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }
  .pine .l1 { top: 0; width: 62%; height: 42%; }
  .pine .l2 { top: 24%; width: 82%; height: 44%; }
  .pine .l3 { top: 50%; width: 100%; height: 48%; }
  .pine-trunk {
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 10%;
    height: 12%;
    translate: -50% 0;
    border-radius: 4px;
    background: #4b2b15;
  }
  .snowman {
    position: absolute;
    right: 40%;
    bottom: 13%;
    width: 54px;
    height: 84px;
    z-index: 4;
  }
  .sm-body,
  .sm-head {
    position: absolute;
    left: 50%;
    translate: -50% 0;
    border-radius: 50%;
    background: linear-gradient(180deg, #ffffff, #dbeafe);
    box-shadow: inset -4px -6px 10px rgba(120, 150, 200, 0.28);
  }
  .sm-body { bottom: 0; width: 42px; height: 42px; }
  .sm-head { bottom: 34px; width: 30px; height: 30px; }
  .sm-hat {
    position: absolute;
    left: 50%;
    bottom: 60px;
    translate: -50% 0;
    width: 32px;
    height: 5px;
    border-radius: 3px;
    background: #1e3a8a;
    box-shadow: 0 -10px 0 -3px #1e3a8a;
  }
  .snow-mound {
    position: absolute;
    left: -4%;
    bottom: -4%;
    width: 44%;
    height: 16%;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.7);
    z-index: 2;
  }

  .particle {
    position: absolute;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.76);
    box-shadow: 0 0 10px rgba(255, 255, 255, 0.65);
    z-index: 5;
    animation-name: float-particle;
    animation-timing-function: ease-in-out;
    animation-iteration-count: infinite;
    animation-direction: alternate;
  }
  .season-spring .particle {
    border-radius: 60% 20% 60% 20%;
    background: rgba(255, 239, 246, 0.88);
  }
  .season-summer .particle {
    background: rgba(255, 255, 255, 0.5);
  }
  .season-autumn .particle {
    border-radius: 2px;
    background: rgba(255, 246, 214, 0.85);
  }
  .season-winter .particle {
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 0 12px rgba(255, 255, 255, 0.95);
    width: 5px;
    height: 5px;
  }
  @keyframes float-particle {
    from { transform: translate3d(0, -10px, 0) scale(0.85); opacity: 0.35; }
    to { transform: translate3d(8px, 20px, 0) scale(1.15); opacity: 0.85; }
  }

  .season-content {
    position: relative;
    z-index: 6;
    width: min(980px, 100%);
    margin: 0 auto;
    padding: 82px 26px 78px;
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
  }
  .season-copy {
    max-width: 56%;
    margin-top: clamp(64px, 15vh, 150px);
  }
  .season-small {
    margin: 0 0 8px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.18em;
    color: var(--muted-ink);
  }
  .season-head {
    margin: 0;
    font-size: clamp(32px, 7vw, 58px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.12;
    text-shadow: 0 1px 0 rgba(255, 255, 255, 0.2);
  }
  .season-word {
    color: var(--accent);
  }
  .season-song {
    margin: 10px 0 4px;
    font-size: clamp(21px, 4.6vw, 36px);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.25;
    color: var(--accent);
    word-break: break-word;
  }
  .season-meta {
    margin: 0;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--muted-ink);
  }
  .season-mood {
    margin-top: 16px;
  }
  .season-mood p {
    margin: 0;
    font-size: clamp(12.5px, 2.2vw, 16px);
    font-weight: 600;
    line-height: 1.75;
    color: var(--ink);
  }
  .season-foot {
    margin-top: auto;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .season-art {
    width: 50px;
    aspect-ratio: 1;
    flex-shrink: 0;
    filter: drop-shadow(0 10px 18px rgba(20, 30, 60, 0.25));
  }
  .season-foot-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--muted-ink);
    writing-mode: vertical-rl;
  }

  .s-reveal {
    opacity: 0;
  }
  .season-slide.active .s-reveal {
    animation: season-rise 0.72s cubic-bezier(0.2, 0.72, 0.24, 1) both;
  }
  .season-slide.active .s-d1 { animation-delay: 0.08s; }
  .season-slide.active .s-d2 { animation-delay: 0.16s; }
  .season-slide.active .s-d3 { animation-delay: 0.26s; }
  .season-slide.active .s-d4 { animation-delay: 0.36s; }
  @keyframes season-rise {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 720px) {
    .season-content {
      padding: 74px 20px 70px;
    }
    .season-copy {
      max-width: 60%;
      margin-top: clamp(46px, 10vh, 84px);
    }
    .season-mood {
      margin-top: 12px;
    }
    .tree {
      right: -2%;
      bottom: 10%;
      width: 50%;
      height: 58%;
    }
    .pine-1 { right: 2%; width: 116px; height: 226px; }
    .pine-2 { right: 26%; width: 86px; height: 170px; }
    .pine-3 { right: 40%; width: 62px; height: 124px; }
    .snowman { right: 36%; width: 44px; height: 68px; }
    .sun { top: 8%; right: 12%; width: 82px; }
    .butterfly { left: 58%; top: 24%; scale: 0.78; }
    .grass-band {
      height: 13%;
    }
    .season-art {
      width: 42px;
    }
    .season-head {
      font-size: clamp(30px, 8vw, 42px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .particle,
    .wing,
    .blade,
    .falling-leaf,
    .cloud,
    .sun {
      animation: none;
    }
    .s-reveal,
    .season-slide.active .s-reveal {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }
</style>
