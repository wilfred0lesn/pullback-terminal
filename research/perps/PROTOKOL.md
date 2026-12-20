# Perps på volatile mønter: låst protokol (skrevet 20. dec 2026, før data er set)

**Data:** Hyperliquids egne timelys, cirka 208 dage, alle aktive perps. Afnoterede mønter mangler (gør resultatet lidt for pænt).
**Univers, uden at kigge frem:** ved hver time de 20 mønter med højest udsving (ATR 24 t / kurs) blandt dem med mindst $2 mio. omsætning de seneste 24 timer.
**Udførelse:** signal på lukket time, handel på næste times åbning. Stop tjekkes i hver time, før alt andet; åbner kursen forbi stoppet, bruges åbningen.
**Omkostning:** 0,095 % pr. side + 0,03 % pr. side til spread og dybde, ekstra 0,05 % ved stop. Funding 0,125 bp i timen betales altid.
**Sikkerhed:** 1 % af kontoen tabes ved stop, højst 4 åbne, samlet gearing højst 5x, ingen nye handler resten af døgnet (UTC) efter −3 %.

**Regler (18 i alt):**
- A Udbrud: lukker over/under de seneste N timer (N = 12, 24, 48), timens omsætning mindst 2x døgnsnittet. Stop 2 ATR, følger med. Ud senest efter H timer (H = 12, 48). 6 varianter.
- B Modtryk: timen har flyttet sig mindst K ATR (K = 3, 4, 5); handles imod. Stop 2 ATR, gevinst 2 ATR, ud efter H timer (H = 6, 24). 6 varianter.
- C Vindere/tabere: stærkeste/svageste afkast over N timer (N = 24, 72, 168) på tværs af universet, tjekkes hver H. time (H = 8, 24): køb nr. 1-2, short nr. 19-20. Stop 3 ATR. 6 varianter.

**Valg:** første 60 % af tiden. Varianten med højest t-værdi (afkast pr. dag efter omkostninger) vælges, uanset om den er positiv.
**Dom:** de sidste 40 %, kun den ene variant, én gang. Godkendt kræver alle: netto over nul, t mindst 1,65, begge halvdele positive, stadig positiv uden de 5 bedste handler, største fald under 20 %.
Ingen ændringer bagefter. Dumper den, står der DUMPET på skærmen.
