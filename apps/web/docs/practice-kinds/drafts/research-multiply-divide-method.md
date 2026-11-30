# How multiplication and division are taught on the soroban

Research read from the web on 2026-11-29 by a helper; its report as it came back. Claims are the helper's; each says how many sources back it.

## Conclusion

**Multiplication.** Use the standard Japanese school method. The multiplicand goes on the rods with its unit digit on a marked unit rod. The multiplier is set at the left with two empty rods between; beginners set it, experts often skip it. You work through the multiplicand from its **last (rightmost) digit**, and through the multiplier from its **first (leftmost) digit**.
- Every one-digit product is treated as two digits (3×1 = "03").
- For the first multiplier digit, the product's tens goes on the rod just right of the multiplicand digit being used. Each later multiplier digit moves the product one rod further right. A zero in the multiplier skips a rod.
- When a multiplicand digit has been multiplied by every multiplier digit, clear it.
- The answer's unit rod is the multiplicand's unit rod plus (number of multiplier digits + 1) rods to the right.

Three independent sources describe exactly this, and a 2025 Japanese university paper gives it as pseudocode: the Ministry of Education's soroban textbook, Kojima (1954, "the standard method taught in grade schools"), and Heffelfinger & Flom ("the one most commonly suggested by the Abacus Committee").

**Division.** Use **shojoho (商除法)**, the method that uses the multiplication table. Every source says it is the only method taught today. Kojima says the older one "has fallen out of general use since about 1930", and the Otaru paper says shojoho alone is used now.
- The dividend goes on the right with its unit on a unit rod. The divisor goes at the left (Kojima: four empty rods between).
- If the divisor is ≤ the same number of leading digits of what remains of the dividend, the quotient digit goes **two rods left** of the leading digit. If it is larger, it goes **one rod left** and you divide into the first two digits.
- Estimate the quotient digit from the first digits only. Subtract quotient × each divisor digit as a two-digit product: for divisor digit j, the tens goes j rods right of the quotient rod, so each later divisor digit moves one rod right.
- The answer's unit rod is the dividend's unit rod minus (number of divisor digits + 1).
- A remainder stays on the dividend's rods and is read with the dividend's original unit rod.

**One disagreement the app must handle: when the multiplicand digit is cleared.**
- Kojima, Heffelfinger and the Otaru pseudocode clear it after its last product. Kojima says the Abacus Committee "frowns upon" clearing it first for beginners, because the digit then has to be held in memory.
- The Ministry textbook teaches the opposite: memorise the digit, clear it, then add the products.
- The final board is the same either way, and no product or carry ever lands on that digit's own rod. I recommend the help shows clear-after and the checker accepts both orders.

## Worked examples
Rods are lettered from the left; each board shows the digit on every rod.

**Multiplication**

**23 × 4 = 92** (multiplicand unit rod E; answer unit rod E+2 = G)
1. Set 4 on A and 23 on D–E. Board: `4 0 0 2 3 0 0`
2. 3×4 = 12: add 1 on F (just right of E) and 2 on G, then clear E. Board: `4 0 0 2 0 1 2`
3. 2×4 = "08": the 0 goes on E, add 8 to F (1→9), then clear D. Board: `4 0 0 0 0 9 2`. The answer 92 reads on F–G, unit G.

**47 × 6 = 282** (unit rod E; answer unit G)
1. Board: `6 0 0 4 7 0 0`
2. 7×6 = 42 on F–G, clear E. Board: `6 0 0 4 0 4 2`
3. 4×6 = 24 on E–F: E gets 2, F goes 4→8; clear D. Board: `6 0 0 0 2 8 2`
- This example never carries on the rods. For a real carry, use the Ministry's 75×4: 20 goes on F–G, then 28 goes on E–F, F reaches 10, so F becomes 0 and E becomes 3. Board `…0 3 0 0` = 300.

**306 × 7 = 2142** (unit rod F; answer unit F+2 = H)
1. Board: `7 0 0 3 0 6 0 0`
2. 6×7 = 42 on G–H, clear F. Board: `7 0 0 3 0 0 4 2`
3. E holds 0: nothing to add or clear. Skip to the next digit.
4. 3×7 = 21 on E–F (anchored to the 3 on D, not to the zero), clear D. Board: `7 0 0 0 2 1 4 2`

**23 × 47 = 1081** (47 on A–B, 23 on E–F, unit rod F; answer unit F+3 = I)
1. Board: `4 7 0 0 2 3 0 0 0`
2. 3×4 = 12 on G–H. Board: `4 7 0 0 2 3 1 2 0`
3. 3×7 = 21 on H–I (one rod further right): H 2→4, I = 1; clear F. Board: `4 7 0 0 2 0 1 4 1`
4. 2×4 = "08" on F–G: G 1→9. Board: `4 7 0 0 2 0 9 4 1`
5. 2×7 = 14 on G–H: G 9+1 = 10, so G = 0 and F = 1; H 4+4 = 8; clear E. Board: `4 7 0 0 0 1 0 8 1`. The answer 1081 reads on F–I.

**Division**
Rule for every step: if the quotient digit sits on rod p, then quotient × the j-th divisor digit is subtracted with its tens on rod p+j and its units on rod p+j+1.

**84 ÷ 4 = 21** (dividend unit rod G; answer unit G−2 = E)
1. Board: `4 0 0 0 0 8 4`
2. 4 ≤ 8, so the quotient goes two rods left of F, on D. Set 2 on D and subtract "08" from E–F (F 8→0). Board: `4 0 0 2 0 0 4`
3. 4 ≤ 4, so the quotient goes on E. Set 1 and subtract "04" from F–G. Board: `4 0 0 2 1 0 0`. The answer 21 reads on D–E.

**96 ÷ 3 = 32**
1. Board: `3 0 0 0 0 9 6`
2. Set 3 on D and subtract 09. Board: `3 0 0 3 0 0 6`
3. Set 2 on E and subtract 06. Board: `3 0 0 3 2 0 0`

**315 ÷ 7 = 45** (unit rod H; answer unit F)
1. Board: `7 0 0 0 0 3 1 5`
2. 7 > 3, so the quotient goes one rod left of F, on E: 31÷7 = 4. Subtract 28 from F–G (31→03). Board: `7 0 0 0 4 0 3 5`
3. 7 > 3 (now on G), so the quotient goes on F: 35÷7 = 5. Subtract 35 from G–H. Board: `7 0 0 0 4 5 0 0`

**552 ÷ 24 = 23** (24 on A–B, 552 on G–I, unit rod I; answer unit I−3 = F)
1. Board: `2 4 0 0 0 0 5 5 2`
2. 24 ≤ 55, so the quotient goes two rods left of G, on E. Estimate 5÷2 = 2 and set 2 on E. Subtract 2×2 = "04" at F–G (G 5→1), then 2×4 = "08" at G–H (15→07). Board: `2 4 0 0 2 0 0 7 2`
3. 24 ≤ 72, so the quotient goes on F. Estimate 7÷2 = 3 and set 3 on F. Subtract "06" at G–H (H 7→1), then 12 at H–I. Board: `2 4 0 0 2 3 0 0 0`

**Fixing a wrong quotient digit**
- **Too high** (the next product can't be subtracted). From the Ministry textbook, 81÷27: put 4, subtract 8, leaving 1; 28 can't come off. Take 1 from the quotient (4→3) and add the divisor's first digit, 2, back on the rod two right of the quotient. You now have 21; subtract 3×7 = 21, giving 3. Kojima does the same in general form: add back (the difference) × the divisor digits already subtracted.
- **Too low** (what remains is ≥ the divisor). Add 1 to the quotient digit and subtract the whole divisor once more. Kojima shows this with 7644÷84; Heffelfinger with 0.14÷1.6.
- **Equal first digits.** Kojima: if the dividend's second digit is smaller than the divisor's, try 9 one rod left; if it is larger, put 1 two rods left.

## Variants
- **Which numbers are set on the board.** All three of these are named by Kojima, Heffelfinger and the Otaru paper:
  - Both numbers set: for beginners.
  - Multiplicand only (片落とし, 方落とし in the paper): experts, who hold the multiplier in their head.
  - Neither set (両落とし): advanced players, who build the product straight onto the board. An app-store listing also describes this.
- **Where the multiplicand starts.** The Ministry and Kojima set the multiplicand's unit on the unit rod and read the answer from a shifted rod. Heffelfinger instead places the multiplicand so the answer lands on a unit rod you chose: count left one rod for each digit of both numbers. Both give the same rod patterns.
- **Other multiplication orders.** Kojima mentions a "less favored" method that builds the product to the left. Japanese Wikibooks (anonymous) starts from the multiplicand's first digit. I found neither as the school method.
- **Kijoho (帰除法).** The older division method, done with a division table (割り声). It came from Edo-period texts and spread to divisors of two or more digits. Japan moved to shojoho through the Meiji era and finished in the Taisho era (Otaru paper); Kojima dates its fall from use to about 1930. Nobody teaches it first.

## The multiplication table (kuku)
- Every source treats kuku up to 9×9 as a prerequisite. Heffelfinger says "one must know the multiplication tables up to 9 x 9"; Kojima says shojoho won because it uses the multiplication table rather than a division table.
- **What is said.** The Ministry textbook has the child say the kuku line at each step: 「３・２が６」, 「３・４ 12」. が is inserted only when the product is one digit.
  - In multiplication the multiplicand digit is said first (for 3×46: "3・4 12", "3・6 18").
  - In division the quotient digit is said first, then the divisor digit ("4・7 28").
- **The two-digit rule.** Heffelfinger says it outright ("3 × 1 = 03"). The Ministry ("two rods right" for one-digit products), Kojima (8×1 set on the second rod) and the Otaru pseudocode all place products the same way.
- **Not confirmed:** whether soroban schools drill the table separately before abacus multiplication. In Japan kuku is part of ordinary grade-school maths. I found nothing on what soroban schools do themselves.

## Typical beginner mistakes
No source gives a systematic list. These come from the teachers' warnings in the Ministry textbook and Kojima, plus one line in Wikibooks.

**Multiplication**
- The product's tens on the wrong rod: one rod off, or anchored to the wrong digit (「九九の答を入れるけたにも気をつけよう」).
- A one-digit product placed as if it had no leading 0 (6 put on the rod just right instead of two right).
- Not moving one rod right for each later multiplier digit, or not skipping a rod for a zero in the multiplier (Kojima's 78×503).
- Products anchored to the zero instead of to the next digit when the multiplicand contains a zero.
- Carry slips (「繰り上がりに気をつけよう」).
- Forgetting to clear a multiplicand digit, then losing track of which digits are done (Kojima).
- Reading the answer from the wrong unit rod: the Ministry repeats 「答の読み方に気をつけよう」, and Wikibooks says this is especially easy to get wrong when the answer's units digit is 0.

**Division**
- The quotient digit one rod off (the one-left/two-left choice).
- A quotient digit too high or too low with no fix.
- The second divisor digit's product not moved one rod right (「１けた下げてひきます」).
- A remainder bigger than the divisor accepted as the answer (「あまりがわる数より小さくなっているかな？」).
- The remainder read from the wrong rod. The trap the Ministry flags is a divisor like 20 or 70, which looks like 2 or 7 on the board.
- A zero digit in the quotient misread (62÷3 = 20 r 2).

## Sources and how well each claim is backed
1. Ministry of Education (MEXT), soroban volume (珠算編) of the braille-textbook guidance, 2024. It has full rod-level steps for both operations, the unit-rod rules, the quotient-placement and fix rules, and the kuku wording. https://www.mext.go.jp/content/20240327-mxt_tokubetu01-000034750_19.pdf
   - Caveat: it is written for blind pupils (six-finger technique, based on a 1978 guide). The method itself matches the standard sources.
2. Kojima, *The Japanese Abacus: Its Use and Theory* (1954), chapters V–VI. https://ia800907.us.archive.org/3/items/japaneseabacus00taka/japaneseabacus00taka.pdf
3. Heffelfinger & Flom, *Abacus: Mystery of the Bead*. http://totton.idirect.com/abacus/pages.htm
4. Otaru University of Commerce paper (2025): pseudocode for the multiplication method and shojoho, the history of kijoho to shojoho, and "only shojoho is used now". https://otaru-uc.ac.jp/wp-content/uploads/2025/03/1_hermes_kudo.pdf
5. Japanese Wikibooks, 珠算 乗算 (anonymous; first-digit variant). https://ja.wikibooks.org/wiki/珠算_乗算

**Claims with two or more independent sources:**
- The multiplication layout and digit order, the two-rod product placement, and skipping a rod for a zero (1–4).
- The multiplication answer's unit rod (1 states it outright; 2's figures agree; 3 gives an equivalent rule).
- Shojoho is the method taught today (2–4, and 1 uses it).
- The one-left/two-left quotient rule (1–3). Wording differs slightly: Kojima compares first digits and then second digits on a tie; Heffelfinger compares digit by digit. They place the quotient the same way.
- Fixing a quotient digit that is too high (1, 2, 3).
- Fixing one that is too low (2, 3).

**Single-source claims:**
- Reading the remainder from the dividend's original unit rod (1).
- The kuku wording and "が" (1).
- Kijoho's history (2 gives the 1930 date; 4 gives the Edo-to-Taisho story).

**Sources disagree:** on when the multiplicand digit is cleared (1 versus 2–4), as described in the conclusion.

**Could not load:** coeteco.jp (blocks automated requests), the APH abacus PDFs (404), and no site of the national soroban federations was reached. So I have no federation-level confirmation of what schools teach first, beyond the Ministry textbook and Kojima.

Nothing was written outside /tmp/sorores.
