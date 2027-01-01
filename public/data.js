/* Champions League — oyuncu, hoca ve diziliş verisi.
   Hem sunucu hem tarayıcı bu dosyayı kullanır.
   Güçler "kariyerinin zirvesi" için tahmindir; istediğinde buradan değiştirilir.
   Mevki kodları: GK KL, CB STP, RB SĞB, LB SLB, DM DOS, CM MO, AM OOS, RW SĞK, LW SLK, ST SF */
(function (root) {
  "use strict";

  var BUDGET = 250;
  // kalıcı lig: 100 milyon € bütçe, fiyatlar güce göre (M€). En iyi dengeli kadro ~88.7 ortalamaya çıkar.
  var PL_BUDGET = 100;
  var PL_PRICE = { 80: 1, 81: 2, 82: 2, 83: 3, 84: 4, 85: 5, 86: 6, 87: 7, 88: 8, 89: 10, 90: 11, 91: 13, 92: 15, 93: 17, 94: 20, 95: 23, 96: 26, 97: 29, 98: 32, 99: 35 };
  function plPrice(ovr) { return ovr <= 80 ? 1 : PL_PRICE[ovr] || 35; }
  var MATCH_SEC = 40;      // her maç gerçek saniye
  var GAP_SEC = 5;         // maçlar arası bekleme

  var LABEL = { GK: "KL", CB: "STP", RB: "SĞB", LB: "SLB", DM: "DOS", CM: "MO", AM: "OOS", RW: "SĞK", LW: "SLK", ST: "SF",
                RWB: "SĞKB", LWB: "SLKB" };
  var LABEL_LONG = { GK: "Kaleci", CB: "Stoper", RB: "Sağ bek", LB: "Sol bek", DM: "Defansif orta saha", CM: "Merkez orta saha",
                     AM: "Forvet arkası", RW: "Sağ kanat", LW: "Sol kanat", ST: "Forvet",
                     RWB: "Sağ kanat bek (sağ bek ya da sağ kanat)", LWB: "Sol kanat bek (sol bek ya da sol kanat)" };

  // Hangi slota hangi mevki etiketli oyuncu girebilir
  var ACCEPT = {
    GK: ["GK"], CB: ["CB"], RB: ["RB"], LB: ["LB"],
    RWB: ["RB"], LWB: ["LB"],
    DM: ["DM", "CM"], CM: ["DM", "CM", "AM"], AM: ["CM", "AM"],
    RW: ["RW"], LW: ["LW"], ST: ["ST"]
  };
  var LANE = { LB: 0, LWB: 0, LW: 0, RB: 2, RWB: 2, RW: 2 }; // diğerleri 1 (merkez)

  var FLAG = { ITA: "🇮🇹", GER: "🇩🇪", ESP: "🇪🇸", CZE: "🇨🇿", URU: "🇺🇾", DEN: "🇩🇰", BEL: "🇧🇪", BRA: "🇧🇷", ENG: "🇬🇧",
    CRO: "🇭🇷", CAN: "🇨🇦", POR: "🇵🇹", FRA: "🇫🇷", NED: "🇳🇱", ARG: "🇦🇷", ECU: "🇪🇨", COL: "🇨🇴", MAR: "🇲🇦",
    RUS: "🇷🇺", NIR: "🇬🇧", WAL: "🇬🇧", EGY: "🇪🇬", TUR: "🇹🇷", GEO: "🇬🇪", NOR: "🇳🇴", NGA: "🇳🇬", CMR: "🇨🇲",
    SWE: "🇸🇪", CIV: "🇨🇮", POL: "🇵🇱", SCO: "🇬🇧", BIH: "🇧🇦", SRB: "🇷🇸", AUT: "🇦🇹", JPN: "🇯🇵", IRL: "🇮🇪", SUI: "🇨🇭", KOR: "🇰🇷", GUI: "🇬🇳", SVN: "🇸🇮", ROU: "🇷🇴", HUN: "🇭🇺", ALG: "🇩🇿", GHA: "🇬🇭" };

  var TAG = { KL: "GK", STP: "CB", SGB: "RB", SLB: "LB", DOS: "DM", MO: "CM", OOS: "AM", SGK: "RW", SLK: "LW", SF: "ST" };

  function price(ovr) {
    var x = Math.max(0, (ovr - 80) / 19);
    return Math.max(1, Math.round(1 + 52 * Math.pow(x, 2.2)));
  }

  var list = [];
  // Kaleci: ad, ülke, boy, genel, kurtarış, pas, hız(çıkış), güç
  function G(name, nat, h, ovr, gk, pas, pac, phy) {
    list.push({ name: name, nat: nat, h: h, pos: ["GK"], ovr: ovr, gk: gk, pas: pas, pac: pac, phy: phy, sho: 0, dri: 0, def: 0 });
  }
  // Saha oyuncusu: ad, ülke, boy, mevkiler, genel, hız, şut, pas, dribling, defans, güç
  function P(name, nat, h, tags, ovr, pac, sho, pas, dri, def, phy) {
    var pos = tags.split(",").map(function (t) { return TAG[t.trim()]; });
    list.push({ name: name, nat: nat, h: h, pos: pos, ovr: ovr, pac: pac, sho: sho, pas: pas, dri: dri, def: def, phy: phy, gk: 0 });
  }

  // ---- Kaleciler
  G("Lev Yashin", "RUS", 189, 96, 98, 71, 60, 80);
  G("Gianluigi Buffon", "ITA", 192, 95, 94, 77, 60, 84);
  G("Manuel Neuer", "GER", 193, 95, 93, 96, 62, 84);
  G("Iker Casillas", "ESP", 185, 93, 92, 72, 68, 76);
  G("Petr Cech", "CZE", 196, 92, 90, 79, 60, 85);
  G("Fernando Muslera", "URU", 190, 85, 83, 76, 63, 80);
  G("Peter Schmeichel", "DEN", 193, 92, 93, 68, 60, 90);
  G("Oliver Kahn", "GER", 188, 93, 94, 62, 60, 90);
  G("Thibaut Courtois", "BEL", 199, 90, 89, 76, 60, 86);
  G("Gianluigi Donnarumma", "ITA", 196, 91, 89, 80, 60, 83);

  // ---- Sol bekler
  P("Paolo Maldini", "ITA", 186, "SLB,STP", 96, 82, 51, 80, 70, 96, 86);
  P("Roberto Carlos", "BRA", 168, "SLB", 91, 90, 82, 76, 78, 80, 80);
  P("Ashley Cole", "ENG", 176, "SLB", 90, 84, 52, 74, 76, 88, 78);
  P("Marcelo", "BRA", 174, "SLB", 90, 83, 73, 84, 91, 83, 83);
  P("Giacinto Facchetti", "ITA", 188, "SLB,STP", 92, 80, 60, 72, 68, 90, 88);
  P("Jordi Alba", "ESP", 170, "SLB", 88, 93, 70, 82, 84, 80, 74);
  P("Alphonso Davies", "CAN", 185, "SLB", 86, 96, 69, 79, 86, 78, 79);
  P("Nuno Mendes", "POR", 176, "SLB,SLK", 87, 91, 65, 79, 83, 81, 80);
  P("Federico Dimarco", "ITA", 175, "SLB,SLK", 86, 82, 75, 82, 82, 77, 75);
  P("Joško Gvardiol", "CRO", 185, "SLB,STP", 86, 83, 59, 73, 77, 84, 85);

  // ---- Stoperler (Maldini yukarıda, bir kez)
  P("Franz Beckenbauer", "GER", 181, "STP,DOS", 95, 75, 69, 90, 83, 90, 81);
  P("Franco Baresi", "ITA", 176, "STP", 94, 72, 55, 80, 72, 95, 80);
  P("Sergio Ramos", "ESP", 184, "STP", 93, 79, 65, 73, 73, 92, 85);
  P("Alessandro Nesta", "ITA", 187, "STP", 93, 80, 50, 70, 68, 95, 82);
  P("Fabio Cannavaro", "ITA", 176, "STP", 92, 75, 42, 62, 62, 93, 82);
  P("Carles Puyol", "ESP", 178, "STP", 91, 70, 40, 62, 55, 93, 88);
  P("Virgil van Dijk", "NED", 193, "STP", 92, 82, 63, 73, 74, 92, 87);
  P("John Terry", "ENG", 187, "STP", 90, 60, 52, 61, 57, 88, 83);
  P("William Saliba", "FRA", 193, "STP", 88, 84, 47, 73, 77, 86, 84);
  P("Alessandro Bastoni", "ITA", 190, "STP", 87, 74, 38, 73, 74, 87, 84);
  P("William Pacho", "ECU", 186, "STP", 85, 87, 48, 66, 68, 79, 84);
  P("Dean Huijsen", "ESP", 197, "STP", 83, 72, 40, 72, 60, 83, 85);
  P("Gabriel Magalhães", "BRA", 190, "STP", 87, 72, 45, 65, 63, 86, 83);
  P("Davinson Sánchez", "COL", 187, "STP", 80, 76, 48, 56, 67, 79, 79);

  // ---- Sağ bekler
  P("Cafu", "BRA", 176, "SGB", 93, 85, 65, 76, 78, 84, 90);
  P("Dani Alves", "BRA", 172, "SGB", 92, 90, 70, 86, 86, 78, 76);
  P("Philipp Lahm", "GER", 170, "SGB,SLB", 92, 86, 61, 84, 86, 88, 68);
  P("Javier Zanetti", "ARG", 177, "SGB,STP", 90, 76, 55, 76, 72, 88, 88);
  P("Lilian Thuram", "FRA", 184, "SGB,STP", 90, 80, 40, 68, 66, 92, 86);
  P("Dani Carvajal", "ESP", 173, "SGB", 87, 82, 55, 79, 81, 83, 81);
  P("Maicon", "BRA", 184, "SGB,SGK", 88, 86, 68, 70, 74, 80, 88);
  P("Achraf Hakimi", "MAR", 181, "SGB", 89, 96, 75, 81, 86, 80, 81);
  P("Jules Koundé", "FRA", 180, "SGB,STP", 86, 84, 47, 69, 76, 86, 81);
  P("Trent Alexander-Arnold", "ENG", 180, "SGB", 87, 82, 69, 89, 80, 80, 73);

  // ---- Defansif orta sahalar (6 numara)
  P("Frank Rijkaard", "NED", 190, "DOS,STP", 91, 68, 62, 80, 74, 88, 90);
  P("Claude Makélélé", "FRA", 174, "DOS", 90, 70, 45, 76, 66, 93, 82);
  P("Sergio Busquets", "ESP", 189, "DOS", 91, 60, 64, 81, 81, 86, 81);
  P("Patrick Vieira", "FRA", 193, "DOS", 92, 72, 66, 82, 76, 88, 94);
  P("Lothar Matthäus", "GER", 174, "DOS,MO", 93, 74, 84, 88, 80, 86, 90);
  P("N'Golo Kanté", "FRA", 168, "DOS,MO", 90, 81, 66, 75, 82, 87, 83);
  P("Rodri", "ESP", 191, "DOS,MO", 92, 68, 76, 82, 82, 86, 86);
  P("Joshua Kimmich", "GER", 177, "DOS,MO", 90, 73, 73, 87, 85, 84, 80);
  P("Moisés Caicedo", "ECU", 178, "DOS", 86, 78, 69, 77, 81, 81, 78);
  P("Lucas Torreira", "URU", 166, "DOS,MO", 82, 77, 70, 77, 80, 79, 78);

  // ---- Merkez orta sahalar (8 numara)
  P("Luka Modrić", "CRO", 172, "MO,OOS", 93, 78, 78, 91, 92, 72, 69);
  P("Andrés Iniesta", "ESP", 171, "MO,OOS", 94, 79, 76, 91, 92, 65, 69);
  P("Federico Valverde", "URU", 182, "MO,SGK,SGB", 89, 89, 83, 85, 85, 81, 83);
  P("Jude Bellingham", "ENG", 186, "MO,OOS", 90, 80, 81, 83, 87, 81, 85);
  P("Steven Gerrard", "ENG", 183, "MO,DOS", 92, 76, 86, 88, 80, 80, 88);
  P("Clarence Seedorf", "NED", 177, "MO,OOS", 88, 80, 80, 84, 82, 67, 83);
  P("Toni Kroos", "GER", 183, "MO", 92, 69, 83, 90, 83, 76, 71);
  P("Frank Lampard", "ENG", 184, "MO,OOS", 91, 70, 87, 84, 78, 64, 84);
  P("Vitinha", "POR", 172, "MO", 86, 74, 73, 82, 87, 75, 72);
  P("Pedri", "ESP", 174, "MO,OOS", 88, 80, 71, 83, 89, 72, 76);

  // ---- Forvet arkaları (10 numara)
  P("Diego Maradona", "ARG", 165, "OOS,SF", 99, 88, 88, 90, 99, 50, 74);
  P("Zinedine Zidane", "FRA", 185, "OOS", 96, 74, 82, 92, 94, 64, 80);
  P("Michel Platini", "FRA", 178, "OOS", 93, 72, 86, 92, 86, 60, 72);
  P("Zico", "BRA", 172, "OOS,SF", 92, 76, 88, 88, 88, 54, 70);
  P("Ronaldinho", "BRA", 181, "OOS,SLK", 94, 82, 86, 90, 97, 48, 74);
  P("Lionel Messi", "ARG", 169, "OOS,SGK,SF", 99, 93, 93, 93, 97, 50, 72);
  P("Kevin De Bruyne", "BEL", 181, "OOS,MO", 92, 76, 87, 93, 86, 68, 80);
  P("Arda Güler", "TUR", 176, "OOS,SGK,MO", 85, 77, 76, 84, 84, 61, 59);
  P("Florian Wirtz", "GER", 177, "OOS,SLK", 88, 78, 78, 84, 88, 56, 66);
  P("Dries Mertens", "BEL", 169, "OOS,SF", 85, 90, 82, 80, 89, 35, 51);

  // ---- Sağ kanatlar
  P("George Best", "NIR", 175, "SGK,SLK", 93, 88, 82, 80, 96, 42, 66);
  P("Mohamed Salah", "EGY", 175, "SGK", 92, 93, 90, 83, 91, 49, 77);
  P("Luís Figo", "POR", 180, "SGK,OOS", 91, 82, 78, 88, 90, 54, 74);
  P("Arjen Robben", "NED", 180, "SGK,SF", 92, 95, 87, 83, 92, 36, 66);
  P("Gareth Bale", "WAL", 185, "SGK,SF,SLK", 93, 95, 88, 86, 88, 62, 79);
  P("Ángel Di María", "ARG", 180, "SGK,OOS,SLK", 89, 90, 82, 87, 88, 51, 71);
  P("Lamine Yamal", "ESP", 180, "SGK,OOS", 91, 88, 82, 86, 94, 40, 58);
  P("Michael Olise", "FRA", 189, "SGK,OOS", 87, 84, 77, 82, 87, 61, 66);
  P("Désiré Doué", "FRA", 181, "SGK,OOS,SF", 86, 84, 76, 75, 83, 53, 68);
  P("Leroy Sané", "GER", 183, "SGK,SLK", 87, 95, 82, 80, 86, 40, 71);

  // ---- Sol kanatlar
  P("Neymar", "BRA", 175, "SLK,SF,OOS", 93, 92, 85, 87, 95, 34, 59);
  P("Franck Ribéry", "FRA", 170, "SLK,OOS", 91, 93, 80, 86, 93, 35, 65);
  P("Eden Hazard", "BEL", 175, "SLK,OOS", 91, 91, 83, 86, 94, 35, 66);
  P("Khvicha Kvaratskhelia", "GEO", 183, "SLK", 88, 85, 81, 82, 88, 44, 73);
  P("Vinícius Júnior", "BRA", 176, "SLK,SF", 92, 95, 84, 80, 91, 35, 71);
  P("Raphinha", "BRA", 176, "SLK,SGK,OOS", 88, 92, 82, 81, 88, 59, 76);
  P("Jérémy Doku", "BEL", 173, "SLK,SGK", 85, 93, 73, 74, 85, 39, 71);
  P("Rafael Leão", "POR", 188, "SLK,SF", 88, 93, 81, 76, 88, 31, 77);
  P("Kenan Yıldız", "TUR", 185, "SLK,SF", 85, 82, 72, 77, 80, 55, 74);
  P("Bradley Barcola", "FRA", 186, "SLK,SF", 85, 87, 78, 77, 82, 45, 70);

  // ---- Forvetler
  P("Cristiano Ronaldo", "POR", 187, "SF", 99, 95, 94, 84, 91, 46, 83);
  P("Ronaldo Nazário", "BRA", 183, "SF", 98, 94, 96, 76, 96, 38, 84);
  P("Gerd Müller", "GER", 176, "SF", 95, 80, 98, 66, 82, 30, 86);
  P("Pelé", "BRA", 173, "SF,OOS", 99, 91, 95, 90, 97, 50, 82);
  P("Luis Suárez", "URU", 182, "SF", 92, 83, 90, 79, 87, 42, 81);
  P("Robert Lewandowski", "POL", 185, "SF", 93, 81, 92, 80, 86, 46, 83);
  P("Thierry Henry", "FRA", 188, "SF,SLK", 94, 92, 92, 82, 92, 44, 80);
  P("Karim Benzema", "FRA", 185, "SF", 92, 84, 88, 84, 87, 41, 79);
  P("Erling Haaland", "NOR", 195, "SF", 93, 90, 93, 68, 81, 49, 89);
  P("Harry Kane", "ENG", 188, "SF,OOS", 92, 73, 93, 85, 84, 52, 84);
  P("Victor Osimhen", "NGA", 185, "SF", 88, 90, 86, 66, 83, 42, 82);
  P("Kylian Mbappé", "FRA", 182, "SF,SLK", 94, 97, 91, 82, 93, 43, 80);
  P("Samuel Eto'o", "CMR", 180, "SF,SGK", 91, 90, 90, 74, 86, 40, 78);
  P("Zlatan Ibrahimović", "SWE", 195, "SF", 92, 81, 91, 82, 86, 35, 87);
  P("Didier Drogba", "CIV", 189, "SF", 90, 80, 88, 70, 80, 42, 94);
  P("Ibrahim Yattara", "GUI", 178, "SF", 97, 91, 97, 86, 92, 39, 86);
  P("Gheorghe Hagi", "ROU", 174, "OOS", 97, 85, 94, 97, 96, 47, 72);
  P("Ricardo Quaresma", "POR", 175, "SGK", 97, 94, 91, 90, 97, 39, 69);
  P("Alex de Souza", "BRA", 175, "OOS", 97, 80, 92, 97, 94, 47, 70);
  P("Ousmane Dembélé", "FRA", 178, "SGK,SF", 90, 94, 79, 83, 88, 43, 62);
  P("Alexander Isak", "SWE", 192, "SF", 87, 86, 84, 72, 81, 38, 73);
  P("Jamal Musiala", "GER", 184, "OOS,SLK", 88, 86, 77, 77, 92, 65, 63);
  P("Bukayo Saka", "ENG", 178, "SGK", 88, 86, 82, 80, 88, 63, 72);
  P("Declan Rice", "ENG", 185, "DOS,MO", 88, 74, 68, 77, 79, 85, 85);
  P("Rúben Dias", "POR", 187, "STP", 87, 65, 38, 65, 68, 88, 88);
  P("Tijjani Reijnders", "NED", 185, "MO,OOS", 85, 82, 79, 80, 84, 77, 79);
  P("Lautaro Martínez", "ARG", 174, "SF", 88, 84, 86, 72, 85, 50, 85);
  P("Marquinhos", "BRA", 183, "STP", 86, 81, 41, 73, 70, 86, 77);
  G("Alisson", "BRA", 193, 89, 88, 85, 60, 84);
  G("Mike Maignan", "FRA", 191, 88, 86, 88, 60, 82);
  P("Cole Palmer", "ENG", 189, "OOS,SGK", 86, 84, 79, 76, 81, 67, 73);
  P("Phil Foden", "ENG", 171, "OOS,SLK,SGK", 87, 84, 80, 83, 89, 60, 62);
  P("Xavi", "ESP", 170, "MO", 94, 73, 78, 93, 88, 69, 67);
  P("Andrea Pirlo", "ITA", 177, "MO,DOS", 93, 60, 75, 94, 83, 61, 66);
  P("Paul Scholes", "ENG", 170, "MO,OOS", 91, 72, 88, 92, 87, 65, 72);
  P("Bastian Schweinsteiger", "GER", 183, "MO,DOS", 90, 64, 82, 86, 83, 79, 81);
  P("Roy Keane", "IRL", 178, "DOS,MO", 90, 75, 72, 84, 78, 90, 90);
  P("Michael Ballack", "GER", 189, "MO,OOS", 89, 76, 88, 85, 80, 78, 88);
  P("Xabi Alonso", "ESP", 183, "DOS,MO", 89, 60, 74, 88, 78, 79, 74);
  P("Edgar Davids", "NED", 169, "MO,DOS", 88, 82, 70, 82, 84, 86, 84);
  P("Paul Pogba", "FRA", 191, "MO,OOS", 88, 77, 81, 86, 85, 66, 86);
  P("Nicolò Barella", "ITA", 175, "MO", 87, 79, 79, 83, 86, 79, 81);
  P("Frenkie de Jong", "NED", 181, "MO,DOS", 87, 82, 69, 86, 87, 77, 78);
  P("Bruno Fernandes", "POR", 179, "OOS,MO", 87, 79, 83, 88, 85, 68, 75);
  P("İlkay Gündoğan", "GER", 180, "MO,OOS", 86, 79, 81, 84, 86, 72, 73);
  P("Marco Verratti", "ITA", 165, "MO,DOS", 86, 70, 60, 85, 90, 79, 67);
  P("Aurélien Tchouaméni", "FRA", 187, "DOS,MO", 85, 74, 70, 80, 79, 82, 82);
  P("Bruno Guimarães", "BRA", 182, "MO,DOS", 85, 72, 75, 82, 85, 81, 82);
  P("João Neves", "POR", 174, "MO,DOS", 85, 79, 71, 80, 80, 73, 67);
  P("Dominik Szoboszlai", "HUN", 186, "MO,OOS", 84, 78, 80, 85, 83, 58, 66);
  P("Eduardo Camavinga", "FRA", 182, "MO,DOS", 84, 80, 68, 81, 83, 78, 81);
  P("Granit Xhaka", "SUI", 185, "MO", 84, 60, 66, 81, 72, 72, 77);
  P("Sergej Milinković-Savić", "SRB", 192, "MO,OOS", 83, 71, 77, 78, 79, 77, 84);
  P("Rodrigo De Paul", "ARG", 180, "MO", 83, 78, 76, 82, 81, 74, 82);
  P("Gavi", "ESP", 173, "MO,OOS", 83, 76, 66, 78, 85, 68, 70);
  P("Teun Koopmeiners", "NED", 183, "MO,OOS", 82, 71, 77, 81, 77, 77, 78);
  P("Leon Goretzka", "GER", 189, "MO,DOS", 82, 84, 73, 79, 80, 77, 76);
  P("Orkun Kökçü", "TUR", 175, "MO,OOS", 80, 73, 72, 82, 80, 66, 77);

  // ---- Daha düşük güçlü oyuncular (açık artırmada güçler arasında belirgin fark olsun diye). Yeni oyuncular buraya eklenir.
  P("Patrice Evra", "FRA", 174, "SLB", 88, 85, 59, 77, 80, 86, 77);
  P("Theo Hernández", "FRA", 184, "SLB", 85, 93, 71, 76, 81, 78, 84);
  P("Ferdi Kadıoğlu", "TUR", 174, "SLB,SGB", 82, 88, 69, 76, 85, 74, 75);
  P("Milos Kerkez", "HUN", 176, "SLB", 81, 85, 60, 71, 77, 74, 78);
  P("David Beckham", "ENG", 180, "SGK", 89, 81, 82, 94, 84, 60, 75);
  P("Riyad Mahrez", "ALG", 179, "SGK", 84, 85, 78, 79, 89, 38, 59);
  P("Mohammed Kudus", "GHA", 177, "SGK", 81, 91, 76, 73, 85, 62, 77);
  P("Sergio Agüero", "ARG", 173, "SF", 89, 89, 90, 77, 88, 33, 73);
  P("Wayne Rooney", "ENG", 176, "SF", 88, 77, 87, 82, 82, 50, 88);
  P("Fernando Torres", "ESP", 186, "SF", 87, 89, 86, 72, 84, 30, 76);
  P("Julián Álvarez", "ARG", 170, "SF", 86, 84, 84, 80, 86, 63, 80);
  P("Viktor Gyökeres", "SWE", 187, "SF", 85, 85, 79, 72, 82, 48, 88);
  G("Edwin van der Sar", "NED", 197, 89, 89, 80, 60, 82);
  G("Jan Oblak", "SVN", 188, 88, 87, 78, 60, 82);
  G("Marc-André ter Stegen", "GER", 187, 87, 86, 86, 60, 82);
  P("Wesley Sneijder", "NED", 170, "OOS", 90, 80, 87, 88, 86, 47, 65);
  P("Lefter Küçükandonyadis", "TUR", 172, "SF", 86, 82, 88, 80, 87, 35, 72);
  G("Taffarel", "BRA", 182, 90, 90, 72, 60, 80);
  P("Gheorghe Popescu", "ROU", 188, "STP", 85, 76, 58, 78, 72, 86, 82);
  P("Sergen Yalçın", "TUR", 172, "OOS", 85, 72, 86, 88, 89, 40, 66);
  P("Arda Turan", "TUR", 177, "SLK", 84, 76, 74, 83, 86, 61, 73);
  P("Bülent Korkmaz", "TUR", 181, "STP", 84, 70, 45, 65, 62, 86, 84);
  G("Volkan Demirel", "TUR", 191, 84, 84, 78, 60, 82);
  P("Tuncay Şanlı", "TUR", 179, "SF", 83, 82, 82, 76, 82, 40, 76);
  P("Şota Arveladze", "GEO", 182, "SF", 83, 78, 85, 72, 80, 35, 72);
  P("Atiba Hutchinson", "CAN", 187, "DOS", 82, 68, 67, 79, 76, 83, 82);
  G("Şenol Güneş", "TUR", 180, 81, 81, 68, 60, 78);
  P("Fatih Tekke", "TUR", 182, "SF", 80, 74, 82, 66, 74, 33, 78);
  P("Mário Jardel", "BRA", 188, "SF", 87, 82, 92, 59, 72, 29, 83);
  P("Lincoln", "BRA", 175, "OOS", 85, 81, 82, 87, 85, 38, 66);
  P("Mario Gómez", "GER", 189, "SF", 86, 75, 88, 63, 74, 34, 79);
  P("Ariel Ortega", "ARG", 170, "OOS", 93, 84, 84, 88, 96, 38, 62);
  P("Nicolas Anelka", "FRA", 185, "SF", 90, 90, 89, 76, 86, 35, 80);
  var BASE = list.length;
  P("Süleyman Seba", "TUR", 175, "SF", 78, 76, 78, 66, 74, 35, 70);
  P("Kobbie Mainoo", "ENG", 175, "MO", 79, 83, 71, 73, 79, 73, 79);
  P("Warren Zaïre-Emery", "FRA", 178, "MO", 79, 78, 66, 75, 78, 75, 74);
  P("İsmail Yüksek", "TUR", 183, "DOS,MO", 76, 76, 64, 71, 73, 72, 78);
  P("Salih Özcan", "TUR", 183, "DOS,MO", 75, 77, 64, 71, 76, 71, 74);
  G("Rui Patrício", "POR", 190, 77, 78, 80, 60, 76);
  G("Kevin Trapp", "GER", 189, 75, 74, 74, 60, 76);
  G("Asmir Begović", "BIH", 199, 72, 72, 72, 60, 80);
  P("Ben Chilwell", "ENG", 180, "SLB", 77, 80, 49, 70, 76, 75, 70);
  P("Marcos Alonso", "ESP", 188, "SLB", 76, 79, 65, 71, 75, 72, 78);
  P("Kieran Tierney", "SCO", 180, "SLB", 75, 89, 58, 69, 73, 70, 80);
  P("Jan Vertonghen", "BEL", 189, "STP", 77, 76, 60, 70, 65, 79, 76);
  P("Chris Smalling", "ENG", 194, "STP", 76, 78, 28, 54, 60, 80, 74);
  P("Dejan Lovren", "CRO", 188, "STP", 74, 63, 38, 57, 59, 75, 74);
  P("Ezri Konsa", "ENG", 183, "STP", 70, 78, 38, 58, 69, 68, 70);
  P("Kieran Trippier", "ENG", 173, "SGB", 77, 83, 56, 73, 72, 74, 73);
  P("Aaron Wan-Bissaka", "ENG", 183, "SGB", 75, 87, 48, 60, 75, 77, 69);
  P("Matty Cash", "POL", 185, "SGB", 70, 82, 63, 65, 70, 57, 62);
  P("Fernandinho", "BRA", 179, "DOS", 77, 80, 73, 75, 77, 72, 75);
  P("Nemanja Matić", "SRB", 194, "DOS", 75, 67, 64, 72, 69, 74, 69);
  P("Tiémoué Bakayoko", "FRA", 189, "DOS", 69, 73, 46, 63, 63, 68, 72);
  P("Aaron Ramsey", "WAL", 183, "MO", 76, 71, 71, 78, 79, 65, 62);
  P("Tomáš Souček", "CZE", 192, "MO", 75, 70, 61, 64, 61, 75, 76);
  P("Jack Wilshere", "ENG", 172, "MO", 69, 76, 62, 73, 74, 58, 57);
  P("Christian Eriksen", "DEN", 181, "OOS", 78, 81, 74, 84, 76, 51, 50);
  P("Isco", "ESP", 176, "OOS", 77, 76, 70, 77, 80, 57, 54);
  P("James Rodríguez", "COL", 180, "OOS", 76, 79, 81, 81, 81, 48, 57);
  P("Jesús Navas", "ESP", 172, "SGK", 74, 91, 64, 71, 77, 58, 50);
  P("Wilfried Zaha", "CIV", 180, "SGK", 74, 91, 68, 61, 82, 32, 68);
  P("Lucas Moura", "BRA", 174, "SGK", 72, 93, 71, 64, 78, 43, 62);
  P("Ivan Perišić", "CRO", 186, "SLK", 76, 86, 78, 74, 75, 41, 72);
  P("Yannick Carrasco", "BEL", 181, "SLK", 75, 91, 71, 73, 77, 31, 58);
  P("Lukas Podolski", "GER", 183, "SLK,SF", 71, 82, 77, 72, 70, 36, 67);
  P("Olivier Giroud", "FRA", 193, "SF", 77, 64, 78, 68, 69, 41, 75);
  P("Edin Džeko", "BIH", 193, "SF", 76, 71, 75, 64, 69, 30, 69);
  P("Mario Mandžukić", "CRO", 190, "SF", 76, 77, 76, 64, 66, 56, 88);
  P("Álvaro Morata", "ESP", 190, "SF", 73, 84, 71, 51, 71, 28, 63);
  // ---- Açık artırma için daha da düşük güçlü oyuncular
  G("Łukasz Fabiański", "POL", 190, 70, 71, 70, 60, 78);
  G("Adrián", "ESP", 190, 68, 67, 65, 60, 74);
  G("Ben Foster", "ENG", 193, 67, 68, 68, 60, 76);
  G("Wayne Hennessey", "WAL", 198, 64, 64, 73, 60, 76);
  P("Aleksandar Kolarov", "SRB", 187, "SLB", 70, 72, 68, 72, 68, 72, 68);
  P("Danny Rose", "ENG", 174, "SLB", 68, 83, 55, 64, 69, 68, 68);
  P("Ryan Bertrand", "ENG", 179, "SLB", 66, 79, 49, 65, 65, 65, 64);
  P("Layvin Kurzawa", "FRA", 182, "SLB", 64, 79, 59, 65, 68, 65, 61);
  P("Jonny Evans", "NIR", 188, "STP", 68, 74, 30, 54, 52, 70, 62);
  P("Per Mertesacker", "GER", 198, "STP", 67, 60, 36, 64, 52, 78, 80);
  P("Phil Jones", "ENG", 185, "STP", 65, 66, 45, 54, 49, 66, 59);
  P("Ron Vlaar", "NED", 187, "STP", 63, 63, 40, 58, 56, 70, 76);
  P("Seamus Coleman", "IRL", 177, "SGB", 70, 81, 62, 68, 70, 72, 66);
  P("Pablo Zabaleta", "ARG", 176, "SGB", 69, 76, 50, 66, 64, 74, 76);
  P("Cédric Soares", "POR", 172, "SGB", 66, 82, 56, 64, 68, 67, 57);
  P("Mikel Arteta", "ESP", 175, "DOS", 69, 60, 62, 78, 72, 66, 60);
  P("Lucas Leiva", "BRA", 178, "DOS", 68, 67, 56, 70, 68, 72, 70);
  P("Mark Noble", "ENG", 182, "DOS", 65, 60, 62, 70, 62, 66, 70);
  P("Scott McTominay", "SCO", 193, "MO", 67, 68, 58, 65, 63, 66, 71);
  P("Fabian Delph", "ENG", 175, "MO", 66, 79, 58, 68, 66, 64, 70);
  P("Tom Cleverley", "ENG", 177, "MO", 63, 76, 58, 68, 66, 56, 62);
  P("Shinji Kagawa", "JPN", 175, "OOS", 70, 82, 62, 71, 73, 51, 38);
  P("Adam Lallana", "ENG", 178, "OOS", 68, 75, 65, 71, 71, 57, 56);
  P("Jesse Lingard", "ENG", 175, "OOS", 66, 83, 59, 62, 67, 30, 43);
  P("Theo Walcott", "ENG", 176, "SGK", 68, 96, 65, 67, 70, 37, 50);
  P("Aaron Lennon", "ENG", 165, "SGK", 66, 92, 55, 64, 70, 45, 52);
  P("Andros Townsend", "ENG", 182, "SGK", 64, 89, 66, 62, 68, 40, 66);
  P("Ashley Young", "ENG", 175, "SLK", 67, 86, 60, 70, 70, 70, 65);
  P("Nathan Redmond", "ENG", 173, "SLK", 64, 87, 59, 60, 68, 25, 45);
  P("Marko Arnautović", "AUT", 192, "SF", 70, 80, 68, 69, 74, 39, 68);
  P("Christian Benteke", "BEL", 190, "SF", 68, 80, 69, 58, 61, 31, 69);
  P("Jermain Defoe", "ENG", 171, "SF", 68, 88, 74, 58, 72, 26, 42);
  P("Peter Crouch", "ENG", 201, "SF", 66, 60, 70, 66, 64, 38, 84);
  P("Andy Carroll", "ENG", 193, "SF", 64, 73, 66, 58, 57, 45, 77);
  P("Troy Deeney", "ENG", 183, "SF", 62, 72, 64, 57, 58, 35, 70);

  // ---- Orta seviye güncel oyuncular (açık artırma ve kadro kurma için, mevki başına 5)
  G("Diogo Costa", "POR", 192, 83, 82, 80, 60, 80);
  G("Gregor Kobel", "SUI", 195, 84, 84, 74, 60, 82);
  G("David Raya", "ESP", 183, 83, 83, 84, 60, 74);
  G("Yassine Bounou", "MAR", 195, 82, 82, 76, 60, 80);
  G("Jordan Pickford", "ENG", 185, 80, 79, 86, 60, 74);
  P("Andrew Robertson", "SCO", 178, "SLB", 83, 85, 61, 75, 77, 78, 74);
  P("Alejandro Grimaldo", "ESP", 171, "SLB", 84, 87, 69, 83, 84, 76, 72);
  P("Ferland Mendy", "FRA", 180, "SLB", 81, 92, 63, 75, 76, 76, 85);
  P("Destiny Udogie", "ITA", 186, "SLB", 80, 89, 66, 71, 78, 73, 79);
  P("Lucas Digne", "FRA", 178, "SLB", 79, 80, 69, 78, 76, 76, 74);
  P("Ibrahima Konaté", "FRA", 194, "STP", 83, 78, 37, 59, 69, 83, 83);
  P("Dayot Upamecano", "FRA", 186, "STP", 82, 83, 45, 63, 72, 81, 83);
  P("Nico Schlotterbeck", "GER", 191, "STP", 82, 78, 56, 66, 72, 84, 78);
  P("Kim Min-jae", "KOR", 190, "STP", 81, 81, 36, 59, 64, 80, 85);
  P("Micky van de Ven", "NED", 193, "STP", 81, 86, 47, 62, 70, 81, 81);
  P("Jeremie Frimpong", "NED", 171, "SGB", 82, 94, 55, 74, 83, 73, 69);
  P("Pedro Porro", "ESP", 173, "SGB", 82, 83, 74, 78, 82, 75, 78);
  P("Denzel Dumfries", "NED", 188, "SGB", 81, 83, 63, 70, 73, 78, 89);
  P("Noussair Mazraoui", "MAR", 183, "SGB", 80, 84, 61, 74, 81, 75, 71);
  P("Kyle Walker", "ENG", 183, "SGB", 79, 92, 63, 72, 73, 77, 80);
  P("Martín Zubimendi", "ESP", 181, "DOS", 83, 67, 68, 76, 77, 80, 73);
  P("Sandro Tonali", "ITA", 181, "DOS", 83, 84, 72, 80, 78, 78, 81);
  P("Casemiro", "BRA", 185, "DOS", 81, 66, 67, 70, 70, 79, 83);
  P("Manuel Locatelli", "ITA", 185, "DOS", 80, 67, 69, 78, 76, 77, 78);
  P("João Palhinha", "POR", 190, "DOS", 80, 63, 64, 69, 71, 81, 88);
  P("Alexis Mac Allister", "ARG", 176, "MO", 84, 72, 80, 83, 83, 72, 74);
  P("Ryan Gravenberch", "NED", 190, "MO", 83, 77, 79, 81, 85, 72, 75);
  P("Enzo Fernández", "ARG", 178, "MO", 82, 74, 72, 80, 79, 74, 78);
  P("Mateo Kovačić", "CRO", 177, "MO", 82, 81, 69, 82, 87, 71, 70);
  P("Youri Tielemans", "BEL", 176, "MO", 80, 72, 78, 82, 78, 68, 67);
  P("Dani Olmo", "ESP", 179, "OOS", 83, 80, 76, 82, 86, 50, 59);
  P("Hakan Çalhanoğlu", "TUR", 178, "OOS,MO", 83, 75, 79, 84, 85, 67, 63);
  P("Lucas Paquetá", "BRA", 180, "OOS", 82, 76, 78, 79, 85, 69, 78);
  P("James Maddison", "ENG", 175, "OOS", 80, 77, 75, 83, 81, 53, 57);
  P("Morgan Gibbs-White", "ENG", 178, "OOS", 79, 76, 73, 76, 80, 59, 71);
  P("Rodrygo", "BRA", 174, "SGK", 83, 88, 79, 77, 84, 31, 61);
  P("Bryan Mbeumo", "CMR", 171, "SGK", 81, 84, 79, 74, 80, 49, 76);
  P("Serge Gnabry", "GER", 176, "SGK", 81, 91, 80, 71, 85, 44, 66);
  P("Pedro Neto", "POR", 172, "SGK", 80, 87, 75, 70, 82, 34, 60);
  P("Federico Chiesa", "ITA", 175, "SGK", 79, 91, 74, 71, 83, 44, 64);
  P("Son Heung-min", "KOR", 183, "SLK", 84, 88, 85, 76, 85, 42, 68);
  P("Kingsley Coman", "FRA", 181, "SLK", 83, 94, 76, 75, 86, 25, 60);
  P("Cody Gakpo", "NED", 189, "SLK", 82, 87, 81, 77, 83, 42, 72);
  P("Gabriel Martinelli", "BRA", 178, "SLK", 82, 89, 76, 74, 84, 45, 71);
  P("Marcus Rashford", "ENG", 186, "SLK", 81, 92, 82, 75, 81, 41, 71);
  P("Ollie Watkins", "ENG", 180, "SF", 82, 85, 80, 70, 77, 49, 76);
  P("Dušan Vlahović", "SRB", 190, "SF", 82, 80, 84, 65, 78, 29, 81);
  P("Marcus Thuram", "FRA", 192, "SF", 82, 85, 81, 72, 81, 51, 78);
  P("Serhou Guirassy", "GUI", 187, "SF", 81, 73, 79, 69, 78, 44, 79);
  P("Benjamin Šeško", "SVN", 194, "SF", 80, 83, 77, 65, 76, 49, 80);

  // ---- Açık artırma sürümleri: bu oyuncular açık artırma odalarında farklı mevki ve güçle çıkar.
  // Sürüm listenin sonuna eklenir, mevcut oyuncu numaraları (Şampiyonlar Ligi kayıtları) değişmez.
  // Asıl oyuncu (noAuc) açık artırmada çıkmaz; sürüm (auc) diğer modlarda ve ligde görünmez.
  // st: hız, şut, pas, dripling, savunma, fizik
  [["Arjen Robben", { tags: "SGK" }], ["Vinícius Júnior", { tags: "SLK" }], ["Zico", { tags: "OOS" }], ["Neymar", { tags: "SLK,OOS" }],
   ["Süleyman Seba", { ovr: 86, st: [80, 87, 72, 81, 36, 76] }], ["Fatih Tekke", { ovr: 83, st: [77, 85, 70, 77, 34, 80] }],
   ["Sergio Agüero", { ovr: 90, st: [90, 92, 78, 89, 33, 74] }],
   // Mevki efsaneleri (yalnızca açık artırma). Her mevkiden bir efsane; bir oyunda en fazla 1 efsane aynı mevkiden, toplam 6'ya kadar (server/auction.js).
   ["Paolo Maldini", { tags: "STP", ovr: 96, st: [82, 51, 82, 72, 97, 88] }],
   ["Franz Beckenbauer", { tags: "STP", ovr: 96, st: [75, 69, 91, 84, 93, 84] }],
   ["Cafu", { ovr: 95, st: [88, 72, 82, 84, 90, 92] }],
   ["Roberto Carlos", { ovr: 95, st: [92, 88, 82, 88, 84, 85] }],
   ["Andrea Pirlo", { ovr: 95, st: [66, 80, 96, 88, 78, 76] }],
   ["Andrés Iniesta", { ovr: 95, st: [82, 82, 96, 96, 72, 72] }],
   ["Ronaldinho", { tags: "SLK", ovr: 99, st: [92, 94, 96, 98, 48, 80] }],
   ["Xavi", { ovr: 95, st: [80, 84, 98, 94, 72, 70] }],
   ["George Best", { tags: "SLK", ovr: 99, st: [97, 92, 90, 99, 44, 70] }],
   ["Gerd Müller", { ovr: 97, st: [84, 98, 72, 88, 32, 88] }]].forEach(function (m) {
    var oi = -1;
    list.forEach(function (x, k) { if (x.name === m[0] && !x.auc) oi = k; });
    if (oi < 0) return;
    var o = list[oi], c = {}, k;
    for (k in o) c[k] = o[k];
    if (m[1].tags) c.pos = m[1].tags.split(",").map(function (t) { return TAG[t.trim()]; });
    if (m[1].ovr) c.ovr = m[1].ovr;
    if (m[1].st) { c.pac = m[1].st[0]; c.sho = m[1].st[1]; c.pas = m[1].st[2]; c.dri = m[1].st[3]; c.def = m[1].st[4]; c.phy = m[1].st[5]; }
    c.auc = true; c.base = oi; o.noAuc = true;
    list.push(c);
  });

  var PLAYERS = list.map(function (p, i) {
    p.id = i;
    p.price = price(p.ovr);
    p.flag = FLAG[p.nat] || "";
    p.low = p.auc ? false : i >= BASE;   // düşük güçlü oyuncu: rastgele kadro ve bot kadrolarında kullanılmaz (açık artırma sürümleri hariç)
    return p;
  });

  // ---- Hocalar: hücum, savunma, orta saha, pres, taktik zekâ, motivasyon, disiplin
  var COACHES = [
    { id: 0, name: "Alex Ferguson", nat: "SCO", price: 14, atk: 90, def: 86, mid: 86, pres: 84, tact: 90, mot: 99, disc: 88,
      note: "Son dakikalarda geri dönüş ustası" },
    { id: 1, name: "Pep Guardiola", nat: "ESP", price: 15, atk: 96, def: 84, mid: 99, pres: 93, tact: 97, mot: 85, disc: 84,
      note: "Topa sahip olma ve orta saha hakimiyeti" },
    { id: 2, name: "José Mourinho", nat: "POR", price: 12, atk: 72, def: 98, mid: 78, pres: 74, tact: 92, mot: 92, disc: 82,
      note: "Kapalı savunma, büyük maç adamı" },
    { id: 3, name: "Carlo Ancelotti", nat: "ITA", price: 12, atk: 86, def: 84, mid: 88, pres: 76, tact: 97, mot: 90, disc: 90,
      note: "Dengeli ve her rakibe uyum sağlar" },
    { id: 4, name: "Arrigo Sacchi", nat: "ITA", price: 15, atk: 93, def: 97, mid: 95, pres: 98, tact: 97, mot: 92, disc: 94,
      note: "Yüksek pres, sıkı savunma hattı" },
    { id: 5, name: "Johan Cruyff", nat: "NED", price: 11, atk: 97, def: 70, mid: 94, pres: 88, tact: 92, mot: 80, disc: 60,
      note: "Hücum futbolu, savunma açıkları" },
    { id: 6, name: "Zinedine Zidane", nat: "FRA", price: 10, atk: 84, def: 82, mid: 86, pres: 74, tact: 86, mot: 94, disc: 88,
      note: "Soyunma odası ve büyük maç yönetimi" },
    { id: 7, name: "Jürgen Klopp", nat: "GER", price: 11, atk: 92, def: 78, mid: 82, pres: 99, tact: 86, mot: 96, disc: 78,
      note: "Yoğun pres, yüksek tempo" },
    { id: 8, name: "Fatih Terim", nat: "TUR", price: 7, atk: 82, def: 82, mid: 78, pres: 82, tact: 82, mot: 97, disc: 68,
      note: "Mücadele ruhu ve tutku" },
    { id: 9, name: "Fabio Capello", nat: "ITA", price: 9, atk: 78, def: 92, mid: 80, pres: 78, tact: 88, mot: 88, disc: 96,
      note: "Disiplin ve sağlam savunma" }
  ];
  COACHES.forEach(function (c) { c.flag = FLAG[c.nat] || ""; });

  // ---- Dizilişler: satırlar en öndeki forvetten başlar, soldan sağa. Kaleci en sona eklenir.
  var FORM_ROWS = {
    "4-3-3": [["LW", "ST", "RW"], ["CM", "DM", "CM"], ["LB", "CB", "CB", "RB"]],
    "4-2-3-1": [["ST"], ["LW", "AM", "RW"], ["DM", "DM"], ["LB", "CB", "CB", "RB"]],
    "3-5-2": [["ST", "ST"], ["CM", "AM", "CM"], ["LWB", "RWB"], ["CB", "CB", "CB"]],
    "4-4-2": [["ST", "ST"], ["LW", "CM", "CM", "RW"], ["LB", "CB", "CB", "RB"]],
    "3-4-3": [["LW", "ST", "RW"], ["LWB", "CM", "CM", "RWB"], ["CB", "CB", "CB"]],
    "4-1-4-1": [["ST"], ["LW", "CM", "CM", "RW"], ["DM"], ["LB", "CB", "CB", "RB"]],
    "4-3-1-2": [["ST", "ST"], ["AM"], ["CM", "DM", "CM"], ["LB", "CB", "CB", "RB"]],
    "4-3-2-1": [["ST"], ["AM", "AM"], ["CM", "DM", "CM"], ["LB", "CB", "CB", "RB"]],
    "4-2-2-2": [["ST", "ST"], ["AM", "AM"], ["DM", "DM"], ["LB", "CB", "CB", "RB"]]
  };
  var FORMATIONS = {};
  Object.keys(FORM_ROWS).forEach(function (name) {
    var rows = FORM_ROWS[name].concat([["GK"]]);
    var slots = [];
    var hasWB = rows.some(function (r) { return r.indexOf("LWB") >= 0 || r.indexOf("RWB") >= 0; });
    rows.forEach(function (row, ri) {
      row.forEach(function (role, ci) {
        var lab = LABEL[role], labLong = LABEL_LONG[role];
        if (hasWB && role === "LW") { lab = "SLA"; labLong = "Sol açık"; }
        if (hasWB && role === "RW") { lab = "SĞA"; labLong = "Sağ açık"; }
        slots.push({ role: role, lab: lab, labLong: labLong, lane: LANE[role] === undefined ? 1 : LANE[role], row: ri, col: ci, n: row.length, rows: rows.length });
      });
    });
    FORMATIONS[name] = { name: name, rows: rows, slots: slots };
  });

  // Kanat bek slotları: sadece SLB (SĞB) olan oynar, mevkileri arasında SF, STP, DOS ya da OOS bulunan oynayamaz
  var WB_BAN = ["ST", "CB", "DM", "AM"];
  // kanat oyuncuları: kendi mevkilerinde kalır, SLKB/SĞKB oynamaz
  var WB_NO = ["Khvicha Kvaratskhelia", "Leroy Sané", "Jérémy Doku", "Son Heung-min", "Kingsley Coman", "Cody Gakpo", "Gabriel Martinelli", "Marcus Rashford", "Ricardo Quaresma", "Bukayo Saka", "Rodrygo", "Pedro Neto", "David Beckham", "Riyad Mahrez", "Mohammed Kudus", "George Best", "Mohamed Salah"];
  // MO boşluğuna giremeyenler (OOS/DOS olsalar da)
  // DOS boşluğuna giremeyenler (MO olsalar da)
  var DM_NO = ["Granit Xhaka"];
  var CM_NO = ["Michel Platini", "Zinedine Zidane", "Dani Alves", "Frank Rijkaard", "Florian Wirtz", "Lionel Messi", "Pelé", "Alex de Souza", "Diego Maradona", "Ronaldinho", "Luís Figo", "Harry Kane", "George Best", "Lamine Yamal", "Franck Ribéry", "Eden Hazard", "Ángel Di María", "Raphinha", "Michael Olise", "Phil Foden", "Désiré Doué", "Cole Palmer", "Kenan Yıldız", "Franz Beckenbauer", "Javier Zanetti", "Gheorghe Hagi", "Zico", "Neymar", "Jamal Musiala", "Patrick Vieira", "Moisés Caicedo", "Wesley Sneijder", "Sergen Yalçın", "Atiba Hutchinson", "Lincoln", "Ariel Ortega"];
  function eligible(role, p) {
    if (role === "CM" && CM_NO.indexOf(p.name) >= 0) return false;
    if (role === "DM" && DM_NO.indexOf(p.name) >= 0) return false;
    var acc = ACCEPT[role], ok = false, i;
    for (i = 0; i < p.pos.length; i++) if (acc.indexOf(p.pos[i]) >= 0) { ok = true; break; }
    if (ok && (role === "LWB" || role === "RWB") && WB_NO.indexOf(p.name) >= 0) return false;
    if (ok && (role === "LWB" || role === "RWB")) for (i = 0; i < p.pos.length; i++) if (WB_BAN.indexOf(p.pos[i]) >= 0) return false;
    return ok;
  }

  // Fotoğraf dosya adı: "Arda Güler" -> arda-guler (public/photos/arda-guler.jpg)
  function slug(name) {
    return String(name).replace(/ı/g, "i").replace(/İ/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
  var api = {
    BUDGET: BUDGET, PL_BUDGET: PL_BUDGET, plPrice: plPrice, MATCH_SEC: MATCH_SEC, GAP_SEC: GAP_SEC, LABEL: LABEL, LABEL_LONG: LABEL_LONG, ACCEPT: ACCEPT,
    PLAYERS: PLAYERS, COACHES: COACHES,
    // oyuncu bu modda kullanılabilir mi (açık artırma sürümleri)
    inMode: function (p, mode) { return mode === "auction" ? !p.noAuc : !p.auc; }, FORMATIONS: FORMATIONS, FORM_NAMES: Object.keys(FORM_ROWS),
    eligible: eligible, slug: slug, price: price, FLAG: FLAG
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL = api;
})(typeof window !== "undefined" ? window : this);
