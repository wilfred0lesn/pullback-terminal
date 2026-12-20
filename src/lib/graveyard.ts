// KIRKEGÅRDEN: alt, projektet har testet med regler, der var låst på forhånd. Tallene er afskrevet fra rapporterne i research.
export interface Grave {
  d: string;
  name: string;
  idea: string;
  res: string;
  why: string;
}
export const GRAVES: Grave[] = [
  { d: "2026-12-20", name: "Månedsskiftet i aktier", idea: "Store fonde skal købe eller sælge aktier sidst på måneden", res: "+36 bp 1997-2023, −13 bp siden", why: "Virkede i 25 år, men ikke i de 43 måneder efter forskernes data" },
  { d: "2026-12-20", name: "58 timeregler i valuta", idea: "Arbejdstid, weekendspring, chok, udbrud og valutastyrke", res: "0 af 58 klarede kravet", why: "Det stærkeste mønster gav 1,1 bp og kostede 1,3 bp at handle" },
  { d: "2026-12-20", name: "Gotobi", idea: "USDJPY stiger mod Tokyo-fixet på japanske betalingsdage", res: "+1,6 bp pr. handel, p 0,14", why: "Kan være held, og den har tabt siden 2021" },
  { d: "2026-12-20", name: "London-fix sidst på måneden", idea: "Kursen vender efter fixet kl. 16", res: "−0,8 bp pr. handel", why: "Taber efter omkostninger" },
  { d: "2026-11-18", name: "Runde 4: trend, carry og momentum", idea: "De kendte valutafaktorer, 23 varianter", res: "0 af 23 klarede kravet", why: "Ingen kunne skelnes fra held, når alle 23 forsøg tælles med" },
  { d: "2026-11-14", name: "Modellen på otte nye krydspar", idea: "Samme regler på par, den aldrig havde set", res: "−0,02R pr. handel, 106 handler", why: "Derfor handles de otte par ikke" },
  { d: "2026-11-14", name: "Den første model", idea: "De oprindelige indstillinger fra scriptet", res: "−0,03R pr. handel, 439 handler", why: "Tabte på kurser, den ikke var bygget på, og blev skiftet ud" },
];
