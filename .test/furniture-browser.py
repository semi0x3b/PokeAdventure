"""로컬 게임 두 버전에서 합성 수첩을 열고 마당·가게 화면을 확인한다."""
import argparse
import json
import secrets
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright

SIZES = ((768, 1024), (1024, 768), (390, 844), (844, 390))
RESET = """async ({generation, pin}) => {
  const name = '시험 수첩';
  await GameStorage.authenticate('register', name, pin);
  const caught = generation === 5 ? POKEMON.map(p => p.id) :
    POKEMON.filter(p => p.gen < generation && p.tier !== 'legend').map(p => p.id);
  if (!caught.includes(25)) caught.push(25);
  if (generation === 0) {
    caught.push(...POKEMON.filter(p => p.gen === 1 && p.tier !== 'legend' && ![25, 1].includes(p.id)).map(p => p.id));
  }
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught, companions:[25], companion:25, yard:[25], seen:['toured','stamps','wordbook','yard','settings'],
    settings:{sound:false, ...GameRules.ageSettings(7)}}, true);
}"""


def open_notebook(page, url, gen):
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_function("window.GameStorage && document.body.dataset.screen === 'locked'")
    page.evaluate(RESET, {"generation": gen, "pin": f"{secrets.randbelow(10000):04d}"})
    page.reload(wait_until="domcontentloaded")
    page.locator(".title-menu").wait_for()


def yard(page):
    page.locator(".title-menu [data-action=yard]").click()
    page.locator(".yard-list").wait_for()
    page.locator('[data-yard-theme=meadow]').click()
    page.locator(".yard-screen").wait_for()


def back(page):
    page.locator("#home-button").click()


def check_fit(page, selector):
    result = page.evaluate("""selector => {
      const section = document.querySelector(selector);
      const width = window.innerWidth, height = window.innerHeight;
      const buttons = Array.from(section.querySelectorAll('button:not([hidden])')).filter(el => el.offsetWidth);
      return {width,height,scroll:document.documentElement.scrollHeight, clipped:buttons.filter(el => {
        const b = el.getBoundingClientRect();
        return b.top < 0 || b.left < 0 || b.bottom > height + 1 || b.right > width + 1;
      }).map(el => el.textContent.trim())};
    }""", selector)
    assert result["scroll"] <= result["height"] + 1 and not result["clipped"], result


def capture(page, output, label):
    png = output / f"{label}.png"
    if page.locator('.yard-pokemon').count():
        page.locator('.yard-pokemon[data-sprite-kind]').first.wait_for(timeout=8000)
    page.wait_for_function("""() => {
      const canvas = document.querySelector('canvas.yard-ground, canvas.yard-tile-art');
      return !canvas || canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] === 255;
    }""")
    page.evaluate(r"""async () => {
      await document.fonts.ready;
      const visible = Array.from(document.querySelectorAll('img')).filter(img =>
        img.offsetWidth && (img.src.startsWith(location.origin) || img.closest('.yard-feed-button')));
      const styled = Array.from(document.querySelectorAll('.furniture-art, .furniture-grid, .furniture-ground-plot')).map(el => {
        const style = getComputedStyle(el).backgroundImage;
        const url = style.match(/url\("([^"]+)"\)/)?.[1];
        if (!url) throw new Error('마당 그림 주소 없음');
        const img = new Image();
        img.src = url;
        return img;
      });
      await Promise.all([...visible, ...styled].map(img => img.decode()));
    }""")
    page.screenshot(path=png, animations="disabled")
    with Image.open(png) as image:
        image.convert("RGB").save(output / f"{label}.webp", quality=84)
    png.unlink()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("baseline")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if any(urlparse(url).hostname not in {"127.0.0.1", "localhost"} for url in (args.url, args.baseline)):
        parser.error("시험 수첩은 로컬에서만 사용합니다")
    args.output.mkdir(exist_ok=True, parents=True)
    results = {"screens": [], "migration": []}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for width, height in SIZES:
            key = f"{width}x{height}"
            context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", has_touch=True)
            second = context.new_page()
            errors = []
            second.on("pageerror", lambda err: errors.append(str(err)))
            open_notebook(second, args.url, 2)
            yard(second)
            assert second.locator(".yard-opening-modal").count() == 0
            second.locator('[data-yard-action=decorate]').click()
            second.get_by_role("button", name="가구 가게").click()
            assert second.locator(".furniture-heading .furniture-stars").inner_text() == "0별"
            assert second.locator(".furniture-card").count() == 6
            check_fit(second, ".furniture-screen")
            capture(second, args.output, f"{key}-shop")
            back(second)
            second.get_by_role("button", name="마당 넓히기").click()
            assert second.get_by_role("button", name="넓히기", exact=True).count() == 1
            assert second.get_by_role("button", name="넓히기").is_disabled()
            assert "21별 더 필요해요" in second.locator(".furniture-price").inner_text()
            check_fit(second, ".furniture-screen")
            capture(second, args.output, f"{key}-expansion")
            if width == 768:
                results["migration"].append({"generation": 2, "balance": 0, "items": 6, "capacity": 10})
            context.close()

            context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", has_touch=True)
            third = context.new_page()
            third.on("pageerror", lambda err: errors.append(str(err)))
            open_notebook(third, args.url, 3)
            third.evaluate("""() => {
              const captures = POKEMON.filter(p => p.gen === 3 && p.tier !== 'legend').slice(0, 36).map(p => p.id);
              const prior = GameStorage.state;
              GameStorage.applyRemote({...prior, caught:[...prior.caught, ...captures], furniture:{captures}});
            }""")
            yard(third)
            third.locator('[data-yard-action=decorate]').click()
            third.get_by_role("button", name="가구 가게").click()
            assert third.locator(".furniture-heading .furniture-stars").inner_text() == "72별"
            third.get_by_role("button", name="다음 쪽").click()
            assert "온천 의자" in third.locator(".furniture-catalog").inner_text()
            third.get_by_role("button", name="앞 쪽").click()
            third.get_by_role("button", name="꽃 화분").click()
            assert third.get_by_role("button", name="사기", exact=True).count() == 1
            assert "사고 나면 69별" in third.locator(".furniture-price").inner_text()
            check_fit(third, ".furniture-screen")
            capture(third, args.output, f"{key}-product")
            third.get_by_role("button", name="사기", exact=True).click()
            third.get_by_text("가지고 있어요", exact=True).wait_for()
            back(third)
            back(third)
            third.get_by_role("button", name="보관함").click()
            check_fit(third, ".furniture-screen")
            capture(third, args.output, f"{key}-inventory")
            third.get_by_role("button", name="꽃 화분").click()
            third.locator('[data-cell="7"]').click()
            assert third.locator('[data-placed=planter]').count() == 1
            check_fit(third, ".furniture-screen")
            capture(third, args.output, f"{key}-decorate")
            third.locator('[data-placed=planter]').click()
            third.get_by_role("button", name="옮기기").click()
            third.locator('[data-cell="13"]').click()
            assert third.evaluate("GameStorage.state.furniture.moves.planter[2]") == 13
            third.set_viewport_size({"width": height, "height": width})
            assert third.locator('[data-placed=planter]').evaluate("el => el.style.getPropertyValue('--x')") == "4"
            assert third.evaluate("GameStorage.state.furniture.moves.planter[2]") == 13
            third.set_viewport_size({"width": width, "height": height})
            old_backup = third.evaluate("GameStorage.exportBackup()")
            third.locator('[data-placed=planter]').click()
            third.get_by_role("button", name="치우기").click()
            third.evaluate("backup => GameStorage.importBackup(backup)", old_backup)
            assert third.evaluate("GameStorage.state.furniture.moves.planter.length") == 1
            assert third.locator('[data-placed=planter]').count() == 0
            third.get_by_role("button", name="마당 넓히기").click()
            third.get_by_role("button", name="넓히기", exact=True).click()
            third.get_by_text("12마리 · 빈 가구 칸 8", exact=True).wait_for()
            third.get_by_role("button", name="마당 넓히기").click()
            third.get_by_role("button", name="넓히기", exact=True).click()
            third.get_by_text("14마리 · 빈 가구 칸 10", exact=True).wait_for()
            assert third.evaluate("GameRules.stars(GameStorage.state).balance") == 6
            assert not errors, errors
            results["screens"].append(key)
            context.close()

        for generation in (1, 2, 3):
            for version, url in (("before", args.baseline), ("after", args.url)):
                page = browser.new_page(viewport={"width": 768, "height": 1024}, reduced_motion="reduce", has_touch=True)
                open_notebook(page, url, generation)
                page.locator(".title-menu [data-action=yard]").click()
                page.locator(".yard-list").wait_for()
                if version == "after":
                    assert page.evaluate("GameRules.stars(GameStorage.state).balance") == 0
                    assert page.locator("[data-yard-theme=picnic]").count() == int(generation >= 2)
                    assert page.locator("[data-yard-theme=hotSpring]").count() == int(generation >= 3)
                    assert page.locator(".yard-opening-modal").count() == 0
                    page.locator("#menu-button").click()
                    assert page.locator('.menu-grid [data-action="yard"]').count() == 0
                    page.locator('.modal-header [data-action="close-modal"]').click()
                    results["migration"].append({"generation": generation, "towns": page.locator("[data-yard-theme]").count(), "balance": 0})
                capture(page, args.output, f"gen{generation}-{version}-villages")
                page.locator("[data-yard-theme=meadow]").click()
                page.locator(".yard-screen").wait_for()
                if version == "after" and generation == 1:
                    assert page.locator(".yard-decorate-note").is_visible()
                    assert page.locator(".yard-decorate").is_hidden()
                capture(page, args.output, f"gen{generation}-{version}-yard")
                page.close()

        page = browser.new_page(viewport={"width": 768, "height": 1024}, reduced_motion="reduce")
        open_notebook(page, args.url, 0)
        assert page.evaluate("GameRules.yardGeneration(GameStorage.state)") == 1
        page.evaluate("GameStorage.completeCapture(1, { learned: true })")
        yard(page)
        page.get_by_text("가구 가게가 열렸어요!", exact=True).wait_for()
        capture(page, args.output, "new-gen2-celebration")
        assert page.evaluate("GameRules.stars(GameStorage.state).balance") == 2
        page.close()
        page = browser.new_page(viewport={"width": 844, "height": 390}, reduced_motion="reduce")
        open_notebook(page, args.url, 2)
        page.locator(".title-menu [data-action=yard]").click()
        page.locator("[data-yard-theme=snow]").click()
        page.get_by_role("heading", name="눈의 마을").wait_for()
        assert page.get_by_role("button", name="모험 가기").count() == 0
        page.locator("#menu-button").click()
        assert page.locator('.menu-grid [data-action="regions"]').count() == 1
        assert page.locator('.menu-grid [data-action="yard"]').count() == 0
        page.locator('.modal-header [data-action="close-modal"]').click()
        back(page)
        page.locator("[data-yard-theme=picnic]").click()
        page.get_by_role("button", name="열기!").click()
        page.get_by_role("button", name="건너뛰기").click()
        page.get_by_role("heading", name="피크닉 마을").wait_for()
        assert page.evaluate("GameStorage.state.yardKeySpent.picnic") == 1
        page.close()
        page = browser.new_page(viewport={"width": 844, "height": 390}, reduced_motion="reduce")
        open_notebook(page, args.url, 5)
        page.evaluate("""() => {
          const pick = QuestionBank.pick;
          window.QuestionBank = { ...QuestionBank, pick(options) {
            const questions = pick(options);
            if (options.allowTrace === false) window.practiceAnswers = questions.map(q => q.options.indexOf(q.answer));
            return questions;
          }};
        }""")
        page.get_by_role("button", name="오늘의 연습").click()
        for index in range(3):
            page.get_by_text(f"{index + 1} / 3", exact=True).wait_for()
            check_fit(page, ".daily-practice")
            assert page.evaluate("""() => {
              const prompt = document.querySelector('.daily-practice .gb-question').getBoundingClientRect();
              const choices = document.querySelector('.daily-practice .gb-choices').getBoundingClientRect();
              return prompt.right <= choices.left || prompt.bottom <= choices.top;
            }""")
            if index == 0:
                capture(page, args.output, "844x390-practice")
            answer = page.evaluate("index => window.practiceAnswers[index]", index)
            page.locator(f".daily-practice [data-answer='{answer}']").click()
        page.get_by_text("가구 별 +2", exact=True).wait_for()
        assert page.evaluate("GameRules.stars(GameStorage.state).balance") == 2
        back(page)
        page.get_by_role("button", name="오늘의 연습").click()
        page.get_by_text("오늘 연습을 마쳤어요!", exact=True).wait_for()
        page.close()
        browser.close()

    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    main()
