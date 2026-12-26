# Champions League – proje notları

## Şampiyonlar Ligi (kalıcı lig) – ASLA SIFIRLANMAMALI
- **26 Aralık 2026: kullanıcı kararıyla KAPALI** (Render askıya alındı, yeni adres champions-league-y2lz). Ana ekrandan
  kaldırıldı, lig ve kendini uyandırma isteği çalışmaz; kod duruyor. Açmak için `server/pl.js` ON (ya da PL_ON=1) ve
  `public/app.js` PL_ON = true. Eski ligin kaydı eski adresteki telefonlarda (champions-league-jwnx), taşınmadı.
- Lig `server/pl.js` içinde, tek bir kayıtta (`rec`) tutulur. Kayıt her değişiklikte sürüm (`v`) artırır ve ligdeki
  telefonlara yedeklenir (`/api/pl/rec`, `localStorage.cl_pl`). Sunucu yeniden başlarsa ilk açan telefon kaydı
  `/api/pl/sync` ile geri yükler; en yüksek sezon/sürüm kazanır.
- Maç sonuçları saklanmaz; `rec` (kadrolar `h1`/`h2`, `order`, `seed`) ile her seferinde aynı maçlar üretilir.
  Bu yüzden **maç motorunu (`server/sim.js`) ya da lig dengesini değiştiren bir güncelleme, oynanmış maçların
  skorlarını değiştirebilir.** Lig sürerken sim değişikliği gerekirse önce kullanıcıya bunu söyle.
- `rec` yapısını geriye uyumsuz değiştirme: alan silme/yeniden adlandırma yok; yeni alanlar eklenir ve eski kayıtta
  yoksa varsayılan değerle çalışılır. Kayıt sürümü geri alınmaz.
- Sunucu yeni açıldığında 10 dakika boyunca kilit/geçiş yapılmaz (telefonlardan kayıt beklenir).
- Telefon bildirimleri (`server/push.js`, sadece Şampiyonlar Ligi): `rec.push` (abonelikler), `rec.vapid` (sunucu anahtarı,
  birleştirmede eskisi kazanır), `rec.pn` (gönderilenler). Maçtan 10 dk önce, transfer açılınca, kapanmadan 1 saat önce.
- Güncellemeleri lig maç saatlerinde (12:00 ve 19:00 Türkiye saati, ~10 dakika) gönderme.

## Çalışma kuralları (kullanıcıdan)
- Kullanıcı "yap" demeden değişiklik yapma; oyun oynanırken gönderme (push) yapma.
- Güncellemelerde hangi kadro türü için olduğunu kullanıcı söyler (Şampiyonlar Ligi / açık artırma / kendi kadronu kur / rastgele); sadece ona uygula.
- Güç dengesini her değişiklikte binlerce maçla test et; efsanelere istenmedikçe dokunma.
