/* Champions League — oyuncu, hoca ve diziliş verisi.
   Hem sunucu hem tarayıcı bu dosyayı kullanır.
   Güçler "kariyerinin zirvesi" için tahmindir; istediğinde buradan değiştirilir.
   Mevki kodları: GK KL, CB STP, RB SĞB, LB SLB, DM DOS, CM MO, AM OOS, RW SĞK, LW SLK, ST SF */
(function (root) {
  "use strict";

  var BUDGET = 250;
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
    RWB: ["RB", "RW"], LWB: ["LB", "LW"],
    DM: ["DM", "CM"], CM: ["DM", "CM", "AM"], AM: ["CM", "AM"],
    RW: ["RW"], LW: ["LW"], ST: ["ST"]
  };
  var LANE = { LB: 0, LWB: 0, LW: 0, RB: 2, RWB: 2, RW: 2 }; // diğerleri 1 (merkez)

  var FLAG = { ITA: "🇮🇹", GER: "🇩🇪", ESP: "🇪🇸", CZE: "🇨🇿", URU: "🇺🇾", DEN: "🇩🇰", BEL: "🇧🇪", BRA: "🇧🇷", ENG: "🇬🇧",
    CRO: "🇭🇷", CAN: "🇨🇦", POR: "🇵🇹", FRA: "🇫🇷", NED: "🇳🇱", ARG: "🇦🇷", ECU: "🇪🇨", COL: "🇨🇴", MAR: "🇲🇦",
    RUS: "🇷🇺", NIR: "🇬🇧", WAL: "🇬🇧", EGY: "🇪🇬", TUR: "🇹🇷", GEO: "🇬🇪", NOR: "🇳🇴", NGA: "🇳🇬", CMR: "🇨🇲",
    SWE: "🇸🇪", CIV: "🇨🇮", POL: "🇵🇱", SCO: "🇬🇧", BIH: "🇧🇦", SRB: "🇷🇸", AUT: "🇦🇹", JPN: "🇯🇵", IRL: "🇮🇪", SUI: "🇨🇭", KOR: "🇰🇷", GUI: "🇬🇳", SVN: "🇸🇮", ROU: "🇷🇴" };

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
  G("Lev Yashin", "RUS", 189, 94, 96, 70, 55, 80);
  G("Gianluigi Buffon", "ITA", 192, 95, 95, 72, 55, 84);
  G("Manuel Neuer", "GER", 193, 95, 94, 90, 68, 84);
  G("Iker Casillas", "ESP", 185, 93, 95, 66, 60, 76);
  G("Petr Cech", "CZE", 196, 92, 93, 64, 52, 85);
  G("Fernando Muslera", "URU", 190, 85, 86, 62, 52, 80);
  G("Peter Schmeichel", "DEN", 193, 92, 93, 68, 58, 90);
  G("Oliver Kahn", "GER", 188, 93, 94, 62, 55, 90);
  G("Thibaut Courtois", "BEL", 199, 94, 94, 70, 58, 86);
  G("Gianluigi Donnarumma", "ITA", 196, 91, 92, 70, 56, 83);

  // ---- Sol bekler
  P("Paolo Maldini", "ITA", 186, "SLB,STP", 96, 78, 55, 80, 70, 96, 86);
  P("Roberto Carlos", "BRA", 168, "SLB,SLK", 91, 90, 82, 76, 78, 80, 80);
  P("Ashley Cole", "ENG", 176, "SLB", 90, 84, 52, 74, 76, 88, 78);
  P("Marcelo", "BRA", 174, "SLB,SLK", 90, 82, 66, 83, 88, 76, 74);
  P("Giacinto Facchetti", "ITA", 188, "SLB,STP", 92, 80, 60, 72, 68, 90, 88);
  P("Jordi Alba", "ESP", 170, "SLB,SLK", 88, 88, 62, 80, 82, 76, 66);
  P("Alphonso Davies", "CAN", 183, "SLB,SLK", 86, 97, 62, 72, 82, 76, 76);
  P("Nuno Mendes", "POR", 180, "SLB,SLK", 87, 91, 60, 76, 84, 80, 74);
  P("Federico Dimarco", "ITA", 175, "SLB,SLK", 86, 78, 76, 84, 78, 74, 72);
  P("Joško Gvardiol", "CRO", 185, "SLB,STP", 86, 80, 52, 70, 72, 86, 82);

  // ---- Stoperler (Maldini yukarıda, bir kez)
  P("Franz Beckenbauer", "GER", 181, "STP,DOS,MO", 97, 76, 70, 92, 85, 92, 82);
  P("Franco Baresi", "ITA", 176, "STP,DOS", 94, 72, 55, 80, 72, 95, 80);
  P("Sergio Ramos", "ESP", 184, "STP,SGB", 93, 77, 66, 74, 66, 92, 90);
  P("Alessandro Nesta", "ITA", 187, "STP", 93, 80, 50, 70, 68, 95, 82);
  P("Fabio Cannavaro", "ITA", 176, "STP", 92, 75, 42, 62, 62, 93, 82);
  P("Carles Puyol", "ESP", 178, "STP,SGB", 91, 70, 40, 62, 55, 93, 88);
  P("Virgil van Dijk", "NED", 193, "STP", 92, 80, 62, 74, 66, 92, 92);
  P("John Terry", "ENG", 187, "STP", 90, 62, 46, 62, 52, 92, 88);
  P("William Saliba", "FRA", 192, "STP", 88, 78, 40, 72, 62, 89, 84);
  P("Alessandro Bastoni", "ITA", 190, "STP,SLB", 87, 74, 42, 80, 70, 86, 80);
  P("William Pacho", "ECU", 190, "STP", 85, 79, 38, 72, 62, 85, 82);
  P("Dean Huijsen", "ESP", 197, "STP", 83, 72, 40, 72, 60, 83, 85);
  P("Gabriel Magalhães", "BRA", 190, "STP", 87, 70, 52, 66, 56, 88, 90);
  P("Davinson Sánchez", "COL", 187, "STP", 80, 76, 35, 60, 50, 80, 84);

  // ---- Sağ bekler
  P("Cafu", "BRA", 176, "SGB,SGK", 93, 85, 65, 76, 78, 84, 90);
  P("Dani Alves", "BRA", 172, "SGB,SGK,MO", 92, 82, 70, 86, 86, 78, 76);
  P("Philipp Lahm", "GER", 170, "SGB,SLB,DOS,MO", 92, 78, 60, 88, 80, 88, 72);
  P("Javier Zanetti", "ARG", 177, "SGB,DOS,STP", 90, 76, 55, 76, 72, 88, 88);
  P("Lilian Thuram", "FRA", 184, "SGB,STP", 90, 80, 40, 68, 66, 92, 86);
  P("Dani Carvajal", "ESP", 173, "SGB", 87, 82, 52, 74, 72, 84, 78);
  P("Maicon", "BRA", 184, "SGB,SGK", 88, 86, 68, 70, 74, 80, 88);
  P("Achraf Hakimi", "MAR", 181, "SGB,SGK", 89, 96, 74, 78, 82, 78, 78);
  P("Jules Koundé", "FRA", 178, "SGB,STP", 86, 83, 42, 74, 74, 86, 76);
  P("Trent Alexander-Arnold", "ENG", 180, "SGB,MO", 87, 76, 70, 93, 76, 72, 68);

  // ---- Defansif orta sahalar (6 numara)
  P("Frank Rijkaard", "NED", 190, "DOS,STP,MO", 91, 68, 62, 80, 74, 88, 90);
  P("Claude Makélélé", "FRA", 174, "DOS", 90, 70, 45, 76, 66, 93, 82);
  P("Sergio Busquets", "ESP", 189, "DOS", 91, 56, 52, 90, 78, 86, 74);
  P("Patrick Vieira", "FRA", 193, "DOS,MO", 92, 72, 66, 82, 76, 88, 94);
  P("Lothar Matthäus", "GER", 174, "DOS,MO", 93, 74, 84, 88, 80, 86, 90);
  P("N'Golo Kanté", "FRA", 168, "DOS,MO", 90, 80, 52, 74, 76, 92, 90);
  P("Rodri", "ESP", 191, "DOS,MO", 92, 62, 70, 90, 78, 88, 86);
  P("Joshua Kimmich", "GER", 177, "DOS,MO,SGB", 90, 72, 70, 90, 80, 82, 78);
  P("Moisés Caicedo", "ECU", 178, "DOS,MO", 86, 76, 62, 78, 76, 86, 84);
  P("Lucas Torreira", "URU", 168, "DOS,MO", 82, 70, 56, 72, 72, 84, 80);

  // ---- Merkez orta sahalar (8 numara)
  P("Luka Modrić", "CRO", 172, "MO,OOS", 93, 72, 74, 92, 92, 70, 72);
  P("Andrés Iniesta", "ESP", 171, "MO,OOS,SLK", 94, 70, 72, 92, 93, 62, 62);
  P("Federico Valverde", "URU", 182, "MO,SGK,SGB", 89, 90, 80, 82, 82, 80, 86);
  P("Jude Bellingham", "ENG", 186, "MO,OOS", 90, 78, 82, 82, 86, 74, 84);
  P("Steven Gerrard", "ENG", 183, "MO,DOS", 92, 76, 86, 88, 80, 80, 88);
  P("Clarence Seedorf", "NED", 177, "MO,OOS", 88, 74, 80, 84, 82, 70, 86);
  P("Toni Kroos", "GER", 183, "MO", 92, 54, 78, 96, 82, 70, 72);
  P("Frank Lampard", "ENG", 184, "MO,OOS", 91, 70, 87, 84, 78, 64, 84);
  P("Vitinha", "POR", 172, "MO", 86, 68, 70, 88, 86, 70, 66);
  P("Pedri", "ESP", 174, "MO,OOS", 88, 70, 68, 88, 90, 68, 64);

  // ---- Forvet arkaları (10 numara)
  P("Diego Maradona", "ARG", 165, "OOS,SF", 98, 84, 88, 90, 99, 50, 74);
  P("Zinedine Zidane", "FRA", 185, "OOS,MO", 96, 70, 82, 92, 94, 66, 82);
  P("Michel Platini", "FRA", 178, "OOS,MO,SF", 93, 72, 86, 92, 86, 60, 72);
  P("Zico", "BRA", 172, "OOS,SF", 92, 76, 88, 88, 88, 54, 70);
  P("Ronaldinho", "BRA", 181, "OOS,SLK,SF", 94, 82, 86, 90, 97, 48, 74);
  P("Lionel Messi", "ARG", 170, "OOS,SGK,SF", 99, 87, 94, 94, 99, 40, 66);
  P("Kevin De Bruyne", "BEL", 181, "OOS,MO,SGK", 94, 76, 86, 96, 86, 62, 80);
  P("Arda Güler", "TUR", 176, "OOS,SGK,MO", 85, 74, 76, 84, 88, 44, 60);
  P("Florian Wirtz", "GER", 177, "OOS,SLK,MO", 88, 78, 78, 86, 90, 50, 66);
  P("Dries Mertens", "BEL", 169, "OOS,SF,SLK", 85, 76, 80, 82, 87, 44, 66);

  // ---- Sağ kanatlar
  P("George Best", "NIR", 175, "SGK,SLK,OOS", 93, 88, 82, 80, 96, 42, 66);
  P("Mohamed Salah", "EGY", 175, "SGK,SF", 92, 92, 88, 80, 90, 50, 74);
  P("Luís Figo", "POR", 180, "SGK,OOS", 91, 82, 78, 88, 90, 54, 74);
  P("Arjen Robben", "NED", 180, "SGK,SF", 92, 92, 88, 80, 92, 44, 76);
  P("Gareth Bale", "WAL", 185, "SGK,SF,SLK", 90, 95, 86, 78, 86, 52, 84);
  P("Ángel Di María", "ARG", 180, "SGK,OOS,SLK", 89, 88, 82, 86, 90, 55, 68);
  P("Lamine Yamal", "ESP", 180, "SGK,OOS", 91, 88, 82, 86, 94, 40, 58);
  P("Michael Olise", "FRA", 184, "SGK,OOS", 87, 80, 80, 84, 90, 46, 70);
  P("Désiré Doué", "FRA", 181, "SGK,OOS,SF", 86, 84, 78, 78, 88, 44, 68);
  P("Leroy Sané", "GER", 184, "SGK,SLK", 87, 94, 80, 78, 86, 42, 70);

  // ---- Sol kanatlar
  P("Neymar", "BRA", 175, "SLK,SF,OOS", 93, 90, 84, 86, 96, 40, 62);
  P("Franck Ribéry", "FRA", 170, "SLK,OOS", 91, 88, 80, 84, 92, 50, 74);
  P("Eden Hazard", "BEL", 175, "SLK,OOS", 91, 88, 82, 84, 95, 46, 70);
  P("Khvicha Kvaratskhelia", "GEO", 183, "SLK", 88, 88, 78, 78, 92, 46, 70);
  P("Vinícius Júnior", "BRA", 176, "SLK,SF", 92, 96, 82, 78, 94, 40, 68);
  P("Raphinha", "BRA", 176, "SLK,SGK,OOS", 88, 86, 80, 82, 86, 52, 70);
  P("Jérémy Doku", "BEL", 175, "SLK,SGK", 85, 93, 70, 74, 92, 42, 64);
  P("Rafael Leão", "POR", 188, "SLK,SF", 88, 93, 78, 72, 90, 40, 84);
  P("Kenan Yıldız", "TUR", 186, "SLK,SF,OOS", 85, 84, 78, 78, 88, 40, 74);
  P("Bradley Barcola", "FRA", 182, "SLK,SF", 85, 93, 76, 70, 86, 40, 70);

  // ---- Forvetler
  P("Cristiano Ronaldo", "POR", 187, "SF,SLK", 97, 92, 96, 80, 90, 40, 92);
  P("Ronaldo Nazário", "BRA", 183, "SF", 98, 94, 96, 76, 96, 38, 84);
  P("Gerd Müller", "GER", 176, "SF", 95, 80, 98, 66, 82, 30, 86);
  P("Pelé", "BRA", 173, "SF,OOS", 98, 90, 94, 88, 96, 50, 82);
  P("Luis Suárez", "URU", 182, "SF", 92, 78, 92, 82, 88, 42, 82);
  P("Robert Lewandowski", "POL", 185, "SF", 93, 76, 95, 80, 85, 44, 86);
  P("Thierry Henry", "FRA", 188, "SF,SLK", 94, 92, 92, 82, 92, 44, 80);
  P("Karim Benzema", "FRA", 185, "SF,OOS", 92, 76, 90, 86, 90, 46, 80);
  P("Erling Haaland", "NOR", 195, "SF", 93, 91, 94, 66, 80, 40, 94);
  P("Harry Kane", "ENG", 188, "SF,OOS", 92, 70, 94, 86, 82, 44, 84);
  P("Victor Osimhen", "NGA", 186, "SF", 88, 90, 86, 62, 82, 38, 86);
  P("Kylian Mbappé", "FRA", 178, "SF,SLK", 94, 98, 90, 80, 92, 38, 78);
  P("Samuel Eto'o", "CMR", 180, "SF,SGK,SLK", 91, 90, 90, 74, 86, 40, 78);
  P("Zlatan Ibrahimović", "SWE", 195, "SF,OOS", 92, 76, 90, 82, 90, 40, 90);
  P("Didier Drogba", "CIV", 189, "SF", 90, 80, 88, 70, 80, 42, 94);
  P("Ibrahim Yattara", "GUI", 178, "SF", 99, 93, 99, 88, 94, 40, 88);
  P("Gheorghe Hagi", "ROU", 174, "OOS", 99, 84, 96, 99, 98, 50, 74);
  P("Ricardo Quaresma", "POR", 175, "SGK", 99, 96, 93, 92, 99, 40, 70);
  P("Alex de Souza", "BRA", 175, "OOS", 99, 78, 94, 99, 96, 50, 72);

  // ---- Daha düşük güçlü oyuncular (açık artırmada güçler arasında belirgin fark olsun diye). Yeni oyuncular buraya eklenir.
  var BASE = list.length;
  G("Rui Patrício", "POR", 190, 77, 78, 60, 52, 76);
  G("Kevin Trapp", "GER", 189, 75, 76, 66, 55, 76);
  G("Asmir Begović", "BIH", 199, 72, 73, 58, 48, 80);
  P("Ben Chilwell", "ENG", 180, "SLB", 77, 80, 66, 74, 74, 76, 74);
  P("Marcos Alonso", "ESP", 188, "SLB", 76, 70, 72, 72, 70, 76, 78);
  P("Kieran Tierney", "SCO", 178, "SLB", 75, 78, 55, 72, 74, 78, 72);
  P("Jan Vertonghen", "BEL", 189, "STP", 77, 60, 52, 72, 68, 80, 76);
  P("Chris Smalling", "ENG", 194, "STP", 76, 62, 45, 60, 60, 80, 82);
  P("Dejan Lovren", "CRO", 188, "STP", 74, 62, 45, 62, 62, 78, 80);
  P("Ezri Konsa", "ENG", 183, "STP", 70, 72, 42, 60, 62, 74, 76);
  P("Kieran Trippier", "ENG", 178, "SGB", 77, 72, 66, 80, 74, 74, 70);
  P("Aaron Wan-Bissaka", "ENG", 183, "SGB", 75, 82, 50, 64, 70, 80, 74);
  P("Matty Cash", "POL", 185, "SGB", 70, 78, 60, 66, 70, 72, 76);
  P("Fernandinho", "BRA", 179, "DOS", 77, 70, 68, 78, 76, 80, 78);
  P("Nemanja Matić", "SRB", 194, "DOS", 75, 52, 60, 74, 66, 78, 86);
  P("Tiémoué Bakayoko", "FRA", 189, "DOS", 69, 72, 55, 66, 68, 72, 80);
  P("Aaron Ramsey", "WAL", 178, "MO", 76, 76, 74, 76, 76, 64, 72);
  P("Tomáš Souček", "CZE", 192, "MO", 75, 62, 72, 68, 66, 74, 84);
  P("Jack Wilshere", "ENG", 172, "MO", 69, 70, 62, 76, 78, 60, 64);
  P("Christian Eriksen", "DEN", 182, "OOS", 78, 62, 74, 86, 78, 56, 66);
  P("Isco", "ESP", 176, "OOS", 77, 70, 72, 80, 86, 50, 60);
  P("James Rodríguez", "COL", 180, "OOS", 76, 66, 80, 82, 78, 44, 64);
  P("Jesús Navas", "ESP", 170, "SGK", 74, 84, 60, 74, 76, 62, 60);
  P("Wilfried Zaha", "CIV", 180, "SGK", 74, 86, 70, 64, 80, 40, 70);
  P("Lucas Moura", "BRA", 172, "SGK", 72, 84, 70, 68, 80, 44, 66);
  P("Ivan Perišić", "CRO", 186, "SLK", 76, 76, 74, 72, 74, 68, 78);
  P("Yannick Carrasco", "BEL", 181, "SLK", 75, 84, 72, 70, 80, 52, 68);
  P("Lukas Podolski", "GER", 183, "SLK,SF", 71, 74, 80, 68, 70, 40, 74);
  P("Olivier Giroud", "FRA", 193, "SF", 77, 62, 78, 66, 66, 46, 84);
  P("Edin Džeko", "BIH", 193, "SF", 76, 66, 78, 70, 72, 44, 82);
  P("Mario Mandžukić", "CRO", 190, "SF", 76, 66, 76, 64, 66, 56, 88);
  P("Álvaro Morata", "ESP", 189, "SF", 73, 76, 76, 62, 68, 42, 80);
  // ---- Açık artırma için daha da düşük güçlü oyuncular
  G("Łukasz Fabiański", "POL", 190, 70, 72, 56, 45, 78);
  G("Adrián", "ESP", 190, 68, 69, 60, 48, 74);
  G("Ben Foster", "ENG", 193, 67, 68, 58, 44, 76);
  G("Wayne Hennessey", "WAL", 195, 64, 65, 52, 40, 76);
  P("Aleksandar Kolarov", "SRB", 187, "SLB", 70, 66, 70, 66, 62, 72, 80);
  P("Danny Rose", "ENG", 174, "SLB", 68, 80, 48, 62, 66, 70, 68);
  P("Ryan Bertrand", "ENG", 179, "SLB", 66, 70, 50, 62, 64, 68, 66);
  P("Layvin Kurzawa", "FRA", 182, "SLB", 64, 76, 52, 62, 66, 64, 64);
  P("Jonny Evans", "NIR", 188, "STP", 68, 58, 40, 62, 62, 72, 76);
  P("Per Mertesacker", "GER", 198, "STP", 67, 42, 36, 64, 52, 78, 80);
  P("Phil Jones", "ENG", 185, "STP", 65, 66, 38, 58, 58, 68, 74);
  P("Ron Vlaar", "NED", 187, "STP", 63, 58, 40, 58, 56, 70, 76);
  P("Seamus Coleman", "IRL", 177, "SGB", 70, 78, 56, 64, 68, 68, 70);
  P("Pablo Zabaleta", "ARG", 176, "SGB", 69, 68, 50, 66, 64, 74, 76);
  P("Cédric Soares", "POR", 172, "SGB", 66, 74, 50, 62, 68, 64, 62);
  P("Mikel Arteta", "ESP", 175, "DOS", 69, 56, 62, 78, 72, 66, 60);
  P("Lucas Leiva", "BRA", 178, "DOS", 68, 60, 56, 70, 68, 72, 70);
  P("Mark Noble", "ENG", 182, "DOS", 65, 52, 62, 70, 62, 66, 70);
  P("Scott McTominay", "SCO", 191, "MO", 67, 66, 62, 66, 62, 68, 78);
  P("Fabian Delph", "ENG", 175, "MO", 66, 66, 58, 68, 66, 64, 70);
  P("Tom Cleverley", "ENG", 177, "MO", 63, 64, 58, 68, 66, 56, 62);
  P("Shinji Kagawa", "JPN", 172, "OOS", 70, 70, 68, 76, 78, 40, 58);
  P("Adam Lallana", "ENG", 172, "OOS", 68, 70, 62, 72, 74, 42, 60);
  P("Jesse Lingard", "ENG", 175, "OOS", 66, 74, 64, 68, 72, 46, 64);
  P("Theo Walcott", "ENG", 176, "SGK", 68, 92, 66, 62, 72, 38, 62);
  P("Aaron Lennon", "ENG", 165, "SGK", 66, 90, 56, 64, 72, 36, 52);
  P("Andros Townsend", "ENG", 182, "SGK", 64, 80, 66, 62, 68, 40, 66);
  P("Ashley Young", "ENG", 175, "SLK", 67, 74, 62, 70, 72, 54, 66);
  P("Nathan Redmond", "ENG", 173, "SLK", 64, 80, 58, 58, 70, 40, 58);
  P("Marko Arnautović", "AUT", 192, "SF", 70, 74, 74, 62, 70, 40, 82);
  P("Christian Benteke", "BEL", 190, "SF", 68, 66, 72, 56, 62, 40, 84);
  P("Jermain Defoe", "ENG", 170, "SF", 68, 78, 76, 56, 70, 36, 66);
  P("Peter Crouch", "ENG", 201, "SF", 66, 52, 70, 66, 64, 38, 84);
  P("Andy Carroll", "ENG", 191, "SF", 64, 56, 70, 52, 56, 36, 88);
  P("Troy Deeney", "ENG", 183, "SF", 62, 60, 66, 52, 56, 36, 80);

  // ---- Orta seviye güncel oyuncular (açık artırma ve kadro kurma için, mevki başına 5)
  G("Diogo Costa", "POR", 188, 83, 84, 72, 52, 80);
  G("Gregor Kobel", "SUI", 194, 84, 85, 68, 50, 82);
  G("David Raya", "ESP", 183, 83, 84, 80, 52, 74);
  G("Yassine Bounou", "MAR", 192, 82, 83, 66, 50, 80);
  G("Jordan Pickford", "ENG", 185, 80, 81, 76, 50, 74);
  P("Andrew Robertson", "SCO", 178, "SLB", 83, 80, 62, 82, 78, 78, 74);
  P("Alejandro Grimaldo", "ESP", 171, "SLB", 84, 80, 74, 86, 82, 72, 66);
  P("Ferland Mendy", "FRA", 180, "SLB", 81, 86, 50, 66, 70, 80, 78);
  P("Destiny Udogie", "ITA", 188, "SLB", 80, 82, 56, 68, 72, 74, 76);
  P("Lucas Digne", "FRA", 178, "SLB", 79, 74, 66, 80, 72, 74, 70);
  P("Ibrahima Konaté", "FRA", 194, "STP", 83, 78, 40, 62, 60, 86, 88);
  P("Dayot Upamecano", "FRA", 186, "STP", 82, 82, 40, 66, 64, 82, 86);
  P("Nico Schlotterbeck", "GER", 191, "STP", 82, 70, 44, 70, 64, 82, 82);
  P("Kim Min-jae", "KOR", 190, "STP", 81, 74, 40, 60, 58, 84, 86);
  P("Micky van de Ven", "NED", 193, "STP", 81, 92, 42, 60, 62, 80, 82);
  P("Jeremie Frimpong", "NED", 171, "SGB", 82, 92, 72, 70, 80, 66, 64);
  P("Pedro Porro", "ESP", 176, "SGB", 82, 82, 68, 76, 78, 72, 72);
  P("Denzel Dumfries", "NED", 188, "SGB", 81, 84, 70, 64, 70, 70, 84);
  P("Noussair Mazraoui", "MAR", 183, "SGB", 80, 78, 56, 72, 76, 74, 70);
  P("Kyle Walker", "ENG", 183, "SGB", 79, 86, 50, 64, 66, 76, 82);
  P("Martín Zubimendi", "ESP", 181, "DOS", 83, 68, 60, 80, 78, 82, 76);
  P("Sandro Tonali", "ITA", 181, "DOS", 83, 74, 70, 82, 78, 78, 78);
  P("Casemiro", "BRA", 185, "DOS", 81, 54, 66, 72, 68, 84, 86);
  P("Manuel Locatelli", "ITA", 187, "DOS", 80, 60, 64, 80, 72, 76, 74);
  P("João Palhinha", "POR", 190, "DOS", 80, 66, 60, 66, 62, 84, 86);
  P("Alexis Mac Allister", "ARG", 174, "MO", 84, 72, 74, 84, 82, 74, 72);
  P("Ryan Gravenberch", "NED", 190, "MO", 83, 78, 66, 76, 82, 72, 78);
  P("Enzo Fernández", "ARG", 178, "MO", 82, 70, 70, 84, 78, 72, 72);
  P("Mateo Kovačić", "CRO", 178, "MO", 82, 70, 66, 80, 86, 70, 68);
  P("Youri Tielemans", "BEL", 176, "MO", 80, 66, 74, 80, 74, 64, 66);
  P("Dani Olmo", "ESP", 179, "OOS", 83, 76, 78, 80, 84, 52, 64);
  P("Hakan Çalhanoğlu", "TUR", 178, "OOS,MO", 83, 62, 80, 86, 74, 72, 76);
  P("Lucas Paquetá", "BRA", 180, "OOS", 82, 74, 72, 80, 84, 64, 70);
  P("James Maddison", "ENG", 175, "OOS", 80, 70, 76, 82, 80, 50, 56);
  P("Morgan Gibbs-White", "ENG", 178, "OOS", 79, 74, 70, 76, 80, 56, 64);
  P("Rodrygo", "BRA", 174, "SGK", 83, 86, 76, 74, 84, 42, 62);
  P("Bryan Mbeumo", "CMR", 171, "SGK", 81, 82, 76, 70, 78, 48, 66);
  P("Serge Gnabry", "GER", 176, "SGK", 81, 84, 78, 72, 80, 44, 70);
  P("Pedro Neto", "POR", 172, "SGK", 80, 88, 66, 70, 82, 40, 58);
  P("Federico Chiesa", "ITA", 175, "SGK", 79, 84, 74, 68, 80, 42, 70);
  P("Son Heung-min", "KOR", 183, "SLK", 84, 86, 84, 76, 80, 40, 70);
  P("Kingsley Coman", "FRA", 180, "SLK", 83, 90, 72, 74, 86, 40, 66);
  P("Cody Gakpo", "NED", 189, "SLK", 82, 78, 80, 72, 78, 42, 76);
  P("Gabriel Martinelli", "BRA", 178, "SLK", 82, 86, 72, 66, 84, 40, 62);
  P("Marcus Rashford", "ENG", 185, "SLK", 81, 88, 80, 70, 78, 40, 70);
  P("Ollie Watkins", "ENG", 180, "SF", 82, 84, 80, 70, 76, 40, 78);
  P("Dušan Vlahović", "SRB", 190, "SF", 82, 76, 86, 60, 70, 38, 84);
  P("Marcus Thuram", "FRA", 192, "SF", 82, 82, 78, 72, 76, 44, 82);
  P("Serhou Guirassy", "GUI", 187, "SF", 81, 78, 84, 60, 70, 38, 82);
  P("Benjamin Šeško", "SVN", 195, "SF", 80, 82, 78, 62, 70, 40, 86);


  var PLAYERS = list.map(function (p, i) {
    p.id = i;
    p.price = price(p.ovr);
    p.flag = FLAG[p.nat] || "";
    p.low = i >= BASE;   // düşük güçlü oyuncu: rastgele kadro ve bot kadrolarında kullanılmaz
    return p;
  });

  // ---- Hocalar: hücum, savunma, orta saha, pres, taktik zekâ, motivasyon, disiplin
  var COACHES = [
    { id: 0, name: "Alex Ferguson", nat: "SCO", price: 14, atk: 88, def: 82, mid: 82, pres: 80, tact: 88, mot: 99, disc: 85,
      note: "Son dakikalarda geri dönüş ustası" },
    { id: 1, name: "Pep Guardiola", nat: "ESP", price: 14, atk: 95, def: 80, mid: 99, pres: 92, tact: 96, mot: 82, disc: 80,
      note: "Topa sahip olma ve orta saha hakimiyeti" },
    { id: 2, name: "José Mourinho", nat: "POR", price: 12, atk: 72, def: 98, mid: 78, pres: 74, tact: 92, mot: 92, disc: 82,
      note: "Kapalı savunma, büyük maç adamı" },
    { id: 3, name: "Carlo Ancelotti", nat: "ITA", price: 12, atk: 86, def: 84, mid: 88, pres: 76, tact: 97, mot: 90, disc: 90,
      note: "Dengeli ve her rakibe uyum sağlar" },
    { id: 4, name: "Arrigo Sacchi", nat: "ITA", price: 11, atk: 86, def: 94, mid: 90, pres: 98, tact: 94, mot: 84, disc: 88,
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
    "5-3-2": [["ST", "ST"], ["CM", "DM", "CM"], ["LWB", "CB", "CB", "CB", "RWB"]],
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

  // Kanat bek slotları: SLB/SLK (SĞB/SĞK) olan oynar, mevkileri arasında SF, STP, DOS ya da OOS bulunan oynayamaz
  var WB_BAN = ["ST", "CB", "DM", "AM"];
  function eligible(role, p) {
    var acc = ACCEPT[role], ok = false, i;
    for (i = 0; i < p.pos.length; i++) if (acc.indexOf(p.pos[i]) >= 0) { ok = true; break; }
    if (ok && (role === "LWB" || role === "RWB")) for (i = 0; i < p.pos.length; i++) if (WB_BAN.indexOf(p.pos[i]) >= 0) return false;
    return ok;
  }

  // Fotoğraf dosya adı: "Arda Güler" -> arda-guler (public/photos/arda-guler.jpg)
  function slug(name) {
    return String(name).replace(/ı/g, "i").replace(/İ/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
  var api = {
    BUDGET: BUDGET, MATCH_SEC: MATCH_SEC, GAP_SEC: GAP_SEC, LABEL: LABEL, LABEL_LONG: LABEL_LONG, ACCEPT: ACCEPT,
    PLAYERS: PLAYERS, COACHES: COACHES, FORMATIONS: FORMATIONS, FORM_NAMES: Object.keys(FORM_ROWS),
    eligible: eligible, slug: slug, price: price, FLAG: FLAG
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL = api;
})(typeof window !== "undefined" ? window : this);
