# Trend over dage på BTC, ETH og SOL: låst protokol (20. dec 2026, før data er set)

**Data:** Coinbase Exchange, offentlige daglige lys (UTC) BTC-USD, ETH-USD, SOL-USD, så langt tilbage som de findes.
**Regel (fast, ingen varianter):** ni vinduer N = 5, 10, 20, 30, 60, 90, 150, 250, 360 dage. Hvert vindue er en lige stor del. Købt, når dagens lukkekurs er mindst lig den højeste lukkekurs i N dage; ud, når lukkekursen falder under et stop, der starter i midten mellem højeste og laveste lukkekurs i N dage og kun kan stige. Andelen pr. mønt = antal købte vinduer / 9.
**Størrelse:** mål for udsving 25 % om året pr. mønt (90 dages udsving), aldrig over 100 % af mønten s andel. Mønterne deler kontoen ligeligt blandt dem, der findes på dagen. Ingen gearing, ingen short.
**Handel:** beslutning på dagens lukkekurs, handel til næste dags åbning. Kun handel, når den ønskede position ændrer sig mere end 5 % af kontoen. Omkostning 0,3 % af handlet beløb (Jupiter 0,1 % + spread og slippage).
**Periode:** træning = alt til og med 31. dec 2021 (kun til kontrol, intet vælges). Dom = 1. jan 2022 til i dag, én gang.
**Godkendt kræver alle:** netto over kontanter, Sharpe mindst 0,5, største fald mindre end halvdelen af køb og hold af samme kurv, positiv i begge halvdele af domsperioden, t mindst 1,65 på månedsafkast. Sammenlign med køb og hold af kurven og med kontanter.
