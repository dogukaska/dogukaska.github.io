# Özel hesap ve yedekleme

[20261206130000_private_backups.sql](migrations/20261206130000_private_backups.sql) dosyasını hedef Supabase projesinin SQL Editor ekranında çalıştır. Cloud başlıkları ve dosyalar, oturum açmış kullanıcının kimliğine göre ayrılır. Uygulama yedek tablosuna anonim erişimin engellendiğini ve kurulum sürümünü doğruladığında bulut seçeneklerini açar. Dosya yeniden çalıştırılabilir.

Supabase Dashboard’da **Authentication → Sign In / Providers → Email** altında **Confirm email** seçeneğini kapat. Üyelik ve giriş e-posta adresi ile parolayla yapılır. Yeni üyeye doğrudan oturum açılır. Kullanıcı oturumu açıkken **Hesap seçenekleri → Parola belirle** üzerinden parolasını değiştirebilir. Bu kurulumda giriş ekranından parola sıfırlama e-postası istenmez.

[`hesap/config.js`](../hesap/config.js) dosyasında yalnızca Project URL ve publishable key kullanılır. Hizmet anahtarları sunucu tarafı işlemleri içindir.

- X Notes notları, taslakları, profil ve not görsellerini bir yedek olarak saklar. Üyelik sırasında otomatik yedekleme seçilirse X Notes açıldığında eşitleme başlar. Başka bir cihazda bulunan ve bir hesaba bağlanmamış notlar için o cihazda ayrıca eşitleme açılır. Mevcut hesaplar otomatik yedeklemeyi Yedekleme menüsünden açabilir. İki cihazda ayrı değişiklikler bulunursa iki kopya korunur. Kullanıcı bulut kopyasını açtığında mevcut yerel kopya kurtarma bölümüne eklenir.
- Metni Seslendir, izin verilen ses aralığını tek bir özel WAV örneği olarak saklar. Metinler ve sonuç dosyaları tarayıcıda işlenir. Hesaba kaydetmek için kayıt veya dosya seçildikten sonra **Benim sesim olarak kaydet** düğmesi kullanılır.
- X Notes’taki `.xnotes` yedeği hesap bağlantısı olmadan indirilebilir ve tekrar açılabilir.

- Hesap profili görünen adı ve profil fotoğrafını aynı özel depolama alanında saklar. X Notes bu alanları oturum açıkken kullanır. Düzenlemeler Hesabım ve X Notes üzerinden yapılabilir.
