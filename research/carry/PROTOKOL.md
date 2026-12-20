# Funding-høst på Hyperliquid: låst protokol (20. dec 2026, før data er set)

**Idé:** køb mønten og short samme beløb i perps. Kursen udligner sig; tilbage er funding (betales hver time), minus omkostninger og ændringer i præmien mellem perp og spot.
**Data:** Hyperliquid `fundingHistory` (fundingRate og premium pr. time) fra børsens start, for de 12 mønter, der har været noteret hele perioden og er blandt de mest handlede: BTC, ETH, SOL, XRP, DOGE, AVAX, LINK, ARB, OP, BNB, LTC, SUI. Mangler en af dem fra start, kommer den med, fra den har 30 dages historik. Daglige lukkekurser til kontroller hentes fra candleSnapshot 1d.
**Konto:** for hver position: spot = N, short-perp med sikkerhed N/2 (2x). Kapital pr. position 1,5N. Højst 4 positioner, lige store, resten i kontanter (0 % rente).
**Omkostning:** pr. åbning og pr. lukning af en position: 2 ben × (0,095 % gebyr + 0,03 % spread) = 0,25 % af N. Præmieændring mellem åbning og lukning tælles med (perp-benet taber, når præmien stiger).
**Regel (beslutning én gang i døgnet, kl. 00 UTC, kun på data til og med dagen før):** gennemsnitlig funding over L dage omregnet til årlig rente. Åbn i de højeste over E % om året (højst 4); luk, når den falder under X % eller bliver den lavest rangerede uden for top 6.
**Varianter (8):** L = 3 eller 14 dage; E = 15 % eller 30 %; X = 0 % eller E/2.
**Valg:** første 60 % af tiden, højeste t-værdi af dagligt afkast efter omkostninger.
**Dom:** sidste 40 %, én gang. Godkendt kræver alle: netto over 0, t mindst 1,65, begge halvdele positive, positiv uden de 5 bedste dage, største fald under 10 %. Sammenlign med "altid BTC+ETH" (åbnet ved start, aldrig lukket) og kontanter.
**Ærlig svaghed, kendt på forhånd:** perp-benet kan blive tvangslukket ved et voldsomt hop; testen tjekker, om kursen nogensinde steg over 45 % inden for et døgn mens positionen var åben, og tæller det som tab af perp-sikkerheden.
