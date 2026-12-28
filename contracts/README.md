# Diller arası sözleşme vektörleri

`test-vectors/` altındaki dosyalar JavaScript (`packages/core-js`) ve Java
(`packages/core-java`) çekirdeklerinin **ortak kabul ölçütüdür**. Doğruluğun
tanımı koddaki formül değil bu dosyalardır: bir formül veya sabit değişikliği iki
dilde de aynı dosyaları geçmeden kabul edilmez.

**Hiçbir beklenen değer test edilen koddan üretilmez.** Tüm koordinat ve jeodezik
referansları bağımsız araçlarla `contracts/tools/generate-vectors.mjs` tarafından
üretilir; üreteç çekirdek kodunu içe aktarmaz.

## Yeniden üretme

```bash
brew install geographiclib        # veya: apt-get install geographiclib-tools libgeographiclib-dev
node contracts/tools/generate-vectors.mjs
```

Girdiler sabit tohumlu (`0x5eedc0de`) bir üreteçten gelir; aynı araç sürümleriyle
çıktı bayt bayt aynıdır. `test-vectors/manifest.json` her dosyanın satır sayısını,
SHA-256 özetini, kaynak komutunu, araç sürümlerini ve atlanan satırları kaydeder.
İki üreteç de başka sürümle çalışmaz: GeographicLib 2.7 ve PROJ 9.9.0 değilse durur
ve hiçbir dosya yazmaz.

`grid-factors.csv`, `local-frame.csv`, `turkiye-tm.csv` ve `wgs84-proj.csv` ayrı bir
üreteçten gelir; o da çekirdek kodunu içe aktarmaz, GeographicLib'in yanında PROJ
ister ve manifest kaydını kendisi yazar:

```bash
node contracts/tools/generate-projection-vectors.mjs           # dört dosyayı yazar
node contracts/tools/generate-projection-vectors.mjs --check   # yalnız karşılaştırır
python3 contracts/tools/check_projection_vectors.py            # 50 basamakla denetler
```

### Bir vektör dosyası değiştiğinde veya eklendiğinde

İki dilin testleri dizindeki her dosyanın satır sayısını ve SHA-256 özetini
manifest ile karşılaştırır; manifestte olmayan dosya da testi düşürür
(`evidence-contract-files.test.mjs`, `EvidenceTest.java`). Üreteç dışında
değişen veya eklenen dosyanın kaydı tek komutla yenilenir; GeographicLib
gerekmez:

```bash
node contracts/tools/update-manifest.mjs DOSYA.csv                       # değişen dosya
node contracts/tools/update-manifest.mjs DOSYA.csv --source "KAYNAK"     # yeni dosya
```

Komut içeriği denetlemez, yalnız kaydeder: önce dosyanın `git diff` çıktısına
bakın. `generate-vectors.mjs` kendi üretmediği dosyaların kaydını korur.
Tolerans sütunu olan yeni bir dosyanın sınırı 1e-8'dir; daha genişi gerekiyorsa
gerekçesiyle iki testteki sınır tablosuna eklenir.

Bu sürümdeki üretim ortamı: GeographicLib 2.7 (`GeoConvert`, `GeodSolve`, C++
kütüphanesi), Python 3.15.2, Apple clang 21. Projeksiyon dosyalarında ayrıca
`TransverseMercatorProj`, `ConicProj` ve `CartConvert` (GeographicLib 2.7) ile
`cs2cs` (PROJ 9.9.0, EPSG v13.102).

### Hız ölçümü

Bu iki araç yalnız ölçer; süre sınırı koymaz ve CI'da çalışmaz. İkincisi önce
`npm run test:java` ister.

```bash
node contracts/tools/benchmark.mjs [--only METİN] [--against DİZİN]   # JavaScript
java -cp build/java-contract io.github.omcoskun.converttools.CoreBenchmark [ESKİ_SINIFLAR]
```

`DİZİN`, deponun başka bir sürümünün açıldığı klasördür. O zaman iki sürüm aynı
süreçte sırayla ölçülür ve oran yazılır; makinenin yükü süreleri değiştirir,
oranları çok az değiştirir. `ESKİ_SINIFLAR` o sürümün derlenmiş sınıflarının
klasörüdür. Eski sürümde olmayan çağrının satırında oran yerine `-` yazar.

## Dosyalar

| Dosya | Satır | Kaynak | Tolerans |
|---|---:|---|---|
| `utm-ups-forward.csv` | 5809 | `GeoConvert -s -u -p 9` (standart zon); `GeoConvert -z ZON -u -p 9` (zorlanmış zon) | 1e-8 m |
| `utm-ups-inverse.csv` | 2966 | `GeoConvert -g -p 9`, girdi `ZONh DOĞU KUZEY` | 1e-8 m (yer mesafesi) |
| `mgrs-forward.csv` | 15378 | `GeoConvert -m -p (HASSASİYET-5)` | birebir metin |
| `mgrs-from-grid.csv` | 3600 | `GeoConvert -m -p (HASSASİYET-5)`, girdi `ZONh DOĞU KUZEY`; tam metre, hücrenin tam katı (10 m–100 km) ve milimetrelik ızgara değerleri | birebir metin |
| `mgrs-cell.csv` | 1853 | `GeoConvert -m -p (HASSASİYET-5)` ve `-u -p 3`, MGRS girdisi: her kare altı hassasiyette yeniden yazılır; zon ve bant sınırları, Norveç, Svalbard, ekvator ve kutuplar dahil | birebir metin; merkezi 80°G–84°K dışındaki iki satırda `utmUps` UPS'tir |
| `mgrs-reverse.csv` | 5428 | `GeoConvert -u -p 9` ve `-g -p 9`, MGRS girdisi (hücre merkezi); `valid=0` GeoConvert'in reddettiği kodlar | 1e-8 m; geçersizde hata zorunlu |
| `mgrs-squares.csv` | 24 | `GeoConvert -u -p 0`; harf düzeninin izin verdiği 192 772 adet 100 km karenin tümü, bant başına bir satır | birebir: kabul sayısı ve kabul listesinin SHA-256 özeti |
| `coordinate-projections.csv` | 1358 | EPSG:3857 `web_mercator.py`; EPSG:326xx/327xx `GeoConvert -z ZONh`; EPSG:5041/5042 GeographicLib `PolarStereographic::UPS()` | 1e-8 m; gidiş-dönüş aynı |
| `ecef.csv` | 2444 | `CartConvert -p 9` (ileri) ve `CartConvert -r -p 9` (ters); 1 172 ileri, 1 272 ters | ileri 1e-8 m/bileşen; ters 1e-11° enlem/boylam, 1e-8 m yükseklik; uzaklığı 1e9 m’yi aşan satırlarda yükseklik için 1e-15·\|h\| |
| `geodesic-wgs84.csv` | 2533 | `GeodSolve -i -f -p 9` | 1,5e-8 m; azimut `\|m12\|·Δα` 1,5e-8 m; a12, m12, M12, M21, S12 aşağıda |
| `geodesic-direct.csv` | 1005 | `GeodSolve -f -p 9` | 1,5e-8 m; son azimut 1e-6°; a12, m12, M12, M21, S12 aşağıda |
| `geodesic-ellipsoids.csv` | 2000 | `GeodSolve -i -f -p 9 -e a f`; küre, f = 1/150, 1/50, −1/150, −1/50 | WGS 84 ters dosyasıyla aynı |
| `geodesic-direct-ellipsoids.csv` | 912 | `GeodSolve -f -p 9 -e a f`; aynı beş elipsoit ve f = 0,0099 | 1,5e-8 m konum; a12, m12, M12, M21, S12 aşağıda |
| `geodtest-sample.csv` | 1000 | `GeodTest.dat` her 500. satırdan biri (aşağıdaki awk kuralı) | 1e-7 m; azimut `\|m12\|·Δα` 1e-7 m |
| `triaxial-inverse.csv` | 70 | `Geod3Solve -i -t a b c -p 15`; Cayley, Dünya benzeri, hafif, oblate, prolate | `1e-10 · b` mesafe; azimut `\|m12\|·Δα` aynı |
| `triaxial-direct.csv` | 80 | `Geod3Solve -t a b c -p 15`; aynı beş elipsoit | `1e-10 · b` konum; son azimut `b·Δα` aynı |
| `triaxial-shortest.csv` | 10 | `Geod3Solve -i`; kısa hattı bulması zor çiftler | `docs/TRIAXIAL_VALIDATION.md` |
| `triaxial-caustic.csv` | 16 | `Geod3Solve -i`; kaustik yakını (m12 ≈ 0) | `docs/TRIAXIAL_VALIDATION.md` |
| `triaxial-cut-locus.csv` | 32 | `Geod3Solve -i`; cut locus üzerindeki çiftlerin simetrik biçimleri | `docs/TRIAXIAL_VALIDATION.md` |
| `triaxial-umbilic-far.csv` | 100 | `Geod3Solve -i`; umbilikten uzak noktalara | `docs/TRIAXIAL_VALIDATION.md` |
| `triaxial-conventions.csv` | 212 | `Geod3Solve -i`; eş uzunluk ve umbilik yön kuralları | `docs/TRIAXIAL_VALIDATION.md` |
| `triaxial-direct-accuracy.csv` | 500 | `Geod3Solve`; doğrudan problem | `docs/TRIAXIAL_VALIDATION.md` |
| `geod3test-sample.csv` | 1000 | `Geod3Test-v1.txt` (CC0-1.0) örneklemi | `docs/TRIAXIAL_VALIDATION.md` |
| `gars.csv` | 3072 | GeographicLib `GARS::Forward/Reverse` | birebir metin; merkez 1e-12° |
| `georef.csv` | 3590 | GeographicLib `Georef::Forward/Reverse` | birebir metin; merkez 1e-12° |
| `display-formats.csv` | 5416 | GeographicLib `DMS::Encode(açı, SECOND/MINUTE, basamak, LATITUDE/LONGITUDE, ':')`; DMS ve DDM, basamak 0–9; rastgele açılar ve taşma/yarım birim kenarları | birebir metin (bileşenler `:` ile) |
| `display-ties.csv` | 2240 | GeographicLib `DMS::Encode`, `display-formats.csv` ile aynı biçim; gösterilen son hanesi tam yarımda kalan açılar (1/8°–1/512° katları), basamak 0–4. DMS satırları ve 0–1 basamaklı DDM satırları `GeoConvert -:` çıktısıyla da aynıdır | birebir metin (yarım, çift haneye) |
| `nmea.csv` | 5416 | GeographicLib `DMS::Encode(açı, MINUTE, basamak, LATITUDE/LONGITUDE, ':')`, `:` kaldırılarak; çözümleme beklentisi tam tamsayı aritmetiğiyle `derece + dakika/60` | birebir metin; çözümlemede yarım son hane |
| `grid-factors.csv` | 2912 | `GeoConvert -s -c -p 9` (standart zon ve UPS); zorlanmış zonda `TransverseMercatorProj -l BOYLAM0 -k 0.9996 -p 9`, zorlanmış UPS'te `ConicProj -c 90 90 -k 0.994 -p 9` (güneyde `-90 -90`) | yakınsama 1e-11°, ölçek 1e-13 |
| `local-frame.csv` | 2050 | `CartConvert -l ENLEM0 BOYLAM0 YÜKSEKLİK0 -p 9` (1 030 ileri) ve `CartConvert -r -l …` (1 020 ters) | 1e-8 m; terste yer mesafesi ve yükseklik |
| `turkiye-tm.csv` | 3549 | `cs2cs TABAN KOD -f %.9f` (1 779 ileri) ve `cs2cs KOD TABAN -f %.14f` (1 770 ters); `turkiye-crs.csv`'deki 32 projeksiyonun her biri için iki yönde 64 nokta, dilim numaralı 14 kodda yalnız orta boylamdan 500 km'ye kadar olanlar | 1e-8 m; terste yer mesafesi |
| `wgs84-proj.csv` | 800 | PROJ: `cs2cs EPSG:4326 KOD -f %.9f` (UTM: Türkiye'de 300, dünyada 200 nokta; UPS: kutup başına 50) ve `cs2cs EPSG:4979 EPSG:4978 -f %.9f` (Türkiye'de 100, dünyada 100 nokta). Her satır iki yönde okunur | 1e-8 m; terste yer mesafesi ve yükseklik |
| `unit-conversions.csv` | 4 | Tanımlar: 1 uluslararası deniz mili = 1852 m, 1 uluslararası ayak = 0,3048 m (kesin) | birebir kesir |
| `holdout.txt` | 1 | Ayrılmış örneklerin anahtarı; `enabled` olmalıdır | birebir |

`geodtest-sample.csv`, Karney'nin 500.000 satırlık resmî `GeodTest.dat`
kümesinden (DOI 10.5281/zenodo.32156, CC0-1.0, MD5
`3461c4dc2500a8bad9394cd530b13dbe`) deterministik olarak seçilmiş 1.000 veri
satırıdır (başlıkla 1.001 satır). 0 tabanlı satır indeksi 500'ün katı olan
satırlar alınır; yani rastgele bloktan 200, diğer sekiz bloktan 100'er satır.
Sütunlar `id,lat1,lon1,azi1,lat2,lon2,azi2,s12,a12,m12,S12`; `id`, `geodtest-`
ön eki ve altı haneli 0 tabanlı satır indeksidir. Dosyanın SHA-256 özeti
`70668bb1889e94de241970da1e72272e50b4c18f14cded81ae10079c18db7830`'dir. Seçim
kuralı `manifest.json` içindeki `selection` alanında aynen durur:

```bash
awk 'BEGIN{print "id,lat1,lon1,azi1,lat2,lon2,azi2,s12,a12,m12,S12"} (NR-1)%500==0 {printf "geodtest-%06d,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s\n", NR-1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10}' GeodTest.dat > contracts/test-vectors/geodtest-sample.csv
```

Bu dosya iki dilin de örnek satırlarda tam set ile aynı 1e-7 m eşiğini
uygulamasını sağlar; tam set ölçümü `docs/GEODESIC_VALIDATION.md` içindedir.
`generate-vectors.mjs` bu dosyayı yeniden üretmez (kaynak veri seti depoda
tutulmaz), yalnız manifest kaydını korur.

`mgrs-squares.csv` her bant için bir satırdır: `zones` zon sayısı (UPS'te 0),
`columns` zon 1, 2 ve 3'ün sütun harfleri (`|` ile ayrılır, üç zonda bir
yinelenir), `rows` satır harfleri. Adaylar zon, sütun, satır sırasıyla denenir;
`candidates` ve `accepted` aday ve kabul sayısıdır. `accepted_sha256`, kabul
edilen her kare için bir `KOD ZON YARIMKÜRE DOĞU KUZEY` satırının (kare merkezi,
metre; satır sonu `\n`) birleşiminin özetidir; yani hangi karelerin kabul
edildiğini ve nereye düştüğünü birlikte sabitler. Toplam 192 772 adayın 98 692'si
geçerlidir (97 920 UTM, 772 UPS).

`contracts/tools/geographiclib-helper.cpp`, GeoConvert'in komut satırından
sunmadığı işlemler (GARS, GEOREF ve GeographicLib'in UPS politika aralığı olan
yaklaşık 83,5°K / 79,5°G dışındaki kutup stereografik) için aynı GeographicLib
sınıflarını doğrudan çağırır. `web_mercator.py`, EPSG:3857'yi 60 basamaklı ondalık
aritmetikle ve çekirdeklerdekinden farklı bir formül biçimiyle
(`ln((1 + sin φ) / cos φ)`; çekirdekler çift duyarlıkta `asinh(tan φ)` kullanır)
hesaplar.

### Girdi okuma tabloları

| Dosya | Satır | İçerik |
|---|---|---|
| `angle-cases.csv` | 188 | Açı metni, eksen, beklenen derece veya hata kodu. Son sütun GeoConvert 2.7'nin sonucudur: `same`, `refused`, `n/a` (metin GeoConvert'e tek parça verilemez) ya da farklı okuduğu değer |
| `input-cases.csv` | 57 | Kabul edilen UTM, bant harfli UTM, tek parça UTM, derece, MGRS, CRS ve uzunluk metinleri; beklenen değerler GeoConvert'ten veya tanımdan |
| `error-cases.csv` | 196 | Reddedilen girdiler ve hata kodları. `NO_CONVERGENCE` için satır ve test yoktur: üç eksenli ters problemde bu kodu üreten bir girdi bilinmiyor |
| `named-point-cases.csv` | 31 | `{ latitude, longitude }` nesnesinden MGRS, GARS ve GEOREF kodu. `first` beklenen koddur, `second` boştur. Beklenen değerler GeoConvert'ten ve GeographicLib 2.7'nin GARS ve GEOREF sınıflarındandır |
| `crs-catalog.csv` | 126 | Desteklenen her CRS kodunun adı, türü, eksenleri (EPSG sırasında), birimi, datumu ve kullanım alanı |
| `turkiye-crs.csv` | 36 | TUREF ve ED50 kodlarının adı, türü, eksenleri (EPSG sırasında), birimi, datumu, taban coğrafi kodu, elipsoidi (a, 1/f), dilim orta meridyeni, ölçeği, doğu ve kuzey başlangıç değeri (false easting, false northing), kullanım alanı |

İlk dört dosyanın satır sayısı iki dilin testlerinde sabittir. Satır eklerken onları
okuyan testlerdeki sayıyı da değiştirin; kırpılmış bir dosya böylece testi geçmez.

Hücrelerde virgül, denetim karakteri ve olağan dışı boşluk `\uXXXX` olarak
yazılır. GeoConvert'in kabul edip bizim reddettiklerimiz bilinçlidir:
UTM'de iki anlama gelen `S` harfi (`36S 500000 4420370`), yarım küre
harfiyle birlikte işaret, toplam biçimi (`39+30`, `39–30`), `39°.5`, `NaN`, 180°'yi
aşan boylam, görünmeyen karakterler (U+200B, U+2063, U+2064) ve `➕` `➖`. Bizim kabul edip onun reddettikleri: ondalık virgül ve `m` harfi.

`crs-catalog.csv`, `node contracts/tools/build-crs-catalog.mjs` ile `projinfo`
çıktısından (PROJ 9.9.0, EPSG v13.102) üretilir; `--check` dosyayı yalnız
karşılaştırır. Alanlar EPSG'deki gibidir: EPSG:32629'un alanı −12,01° ile −6°
boylamları ve 0° ile 84,01° enlemleri arasıdır, öteki UTM zonları tam derecelidir.

`turkiye-crs.csv`, `node contracts/tools/build-turkiye-crs.mjs` ile aynı kaynaktan
üretilir (`--check` yalnız karşılaştırır). Projeksiyon sütunları projeksiyon
olmayan dört kodda (EPSG:5250, 5251, 5252, 4230) boştur. Başlangıç enlemi bütün
kodlarda 0'dır; sütunu yoktur, üreteç başka bir değer görürse durur. TM ve 3°
Gauss-Krüger kodlarında EPSG'nin ilk ekseni kuzey, ED50 / UTM kodlarında
doğudur. EPSG'deki öteki iki TUREF kodu (EPSG:5636 LAEA Europe, EPSG:5637 LCC
Europe) TM olmadığı için dosyada yoktur.

`npm run test:parity` iki çekirdeği sabit tohumlu 40 000 rastgele ve bozuk
girdiyle karşılaştırır; `-- --count N --seed S` ile büyütülür, `--geoconvert`
aynı açıları GeoConvert'e de sorar. Bütün birim çiftleri ve Türkiye modülünün
bütün kod çiftleri (alanın içinde ve dışında) her çalıştırmada denenir. Eksik, fazla veya yanlış türde alan taşıyan
nesneler Java'da yazılamadığı için yalnız JavaScript'te denetlenir. Sürüm iş akışı da
paketlemeden önce bu karşılaştırmayı çalıştırır.

### Kapsanan kenar durumları

Zon sınırları (her 6° sınırı, sınırın 1e-9° doğusu ve batısı), Norveç (56°–64°K,
3°–12°D) ve Svalbard (72°–84°K, 0°–42°D) istisnaları ve sınırları, 80°G ve 84°K
sınırları (±1e-9°), her iki kutup, ±180° antimeridyen, ekvator (0 ve ±1e-9°), UPS
halkası, MGRS bant sınırları, 100 km kare kenarlarının 1 mm iki yanı, rastgele
noktalar, EPSG:326xx ve 327xx'te ekvator (güney CRS'te 10 000 km false
northing), işaret biti negatif sıfır olan `-0` enlem/boylam (yalnız, karşıt
eksen 0 iken ve ikisi birlikte; görüntü ve NMEA'da 0, 1, 2, 4 basamak, MGRS'te
0, 1, 2, 4 hassasiyet), GARS/GEOREF hücre sınırları (0,001'–59' çizgileri ve 1e-13° /
1e-12° iki yanı, dört çeyrek). Jeodezikte: kutuplar, tam ve yakın antipodlar, ekvatoral ve meridyenel
hatlar, antimeridyen geçişi, 1 mm–1 km kısa hatlar, 1500 küresel rastgele çift,
500 kısa ve 500 antipoda yakın rastgele çift; ECEF'te iki kutup birkaç
boylamla, ekvator, 0/±90/±180° boylamları, −6 356 752 m ve benzeri derin
noktalar, 40 000 km'ye yükseklikler, 7 000–40 000 km yarıçaplı 200 uzak nokta
ve 10 km altındaki merkez çevresi (x = y = 0 ekseni ve z = 0 ekvator düzlemi
dahil); ayrıca `GeodTest.dat`'ın her
bloğundan örneklenen 1.000 satır (`geodtest-sample.csv`).

İki çok elipsoitli dosya `id,ellipsoid,a,f` sütunlarıyla başlar, sonra WGS 84
dosyalarıyla aynı sütunları taşır. Kendi rastgele sayı üreteçleri (tohum
`0xe111b5e`) vardır; bu yüzden eklenmeleri diğer dosyaları bayt bayt
değiştirmedi (manifest SHA-256 özetleriyle doğrulandı). Her elipsoit için kenar
satırları, 150 rastgele, 100 antipoda yakın, 25 kısa, 100 ekvatora yakın ve 20
meridyenel çift ile 152 doğrudan durum üretilir (f = 0,0099 yalnız doğrudan
dosyadadır). Ekvatora yakın prolate satırlar,
JavaScript çözücüsünün GeographicLib C++'tan ayrıldığı bir hatayı (9,5 cm)
yakalamak için eklendi; eski kod bu dosyada 3 satırda 3,8 mm'ye kadar hata verir.

Yeni sütunlar: ters dosyalarda `arcDegrees`, `geodesicScale12`,
`geodesicScale21`, `areaSquareMetres` (`reducedLengthMetres` zaten vardı);
doğrudan dosyalarda `expectedArcDegrees`, `expectedReducedLengthMetres`,
`expectedGeodesicScale12`, `expectedGeodesicScale21`,
`expectedAreaSquareMetres`. Azimutun boş olduğu satırlarda (rota benzersiz
değil) M12, M21 ve S12 de boştur; a12 ve m12 rotadan bağımsız olduğu için
doludur.

## Tolerans gerekçeleri

Tolerans sütunları CSV'dedir, üst sınırları ise testlerin içindedir: sınırı aşan
bir satır, sonuç doğru olsa bile testi düşürür.

- **Üç eksenli geodezik: `1e-10 · b`.** Geod3Solve yakın umbilik noktalarda
  kendi hesabında 1e-11 · b düzeyinde hata yapar (docs/TRIAXIAL_VALIDATION.md);
  tolerans bunu kapsar, diğer satırlarda farklar 5e-14 · b altındadır.
  `triaxial-shortest` 1e-13 · b, `triaxial-umbilic-far` ve
  `triaxial-direct-accuracy` 5e-14 · b ile sınanır.
  Geod3Solve m12, M12, M21 yazmaz; bunlar testlerde sonlu farklarla, oblate
  sınırda iki eksenli çözücüyle ve kürede kapalı formlarla denetlenir. Tam
  antipodlar dosyada yoktur: Geod3Solve `-i` orada geçersiz hat verebilir.

- **ECEF: ileri 1e-8 m, ters 1e-11° / 1e-8 m; uzakta 1e-15·|h|.** CartConvert
  `-p 9` X, Y, Z ve yüksekliği 9 ondalıkla, enlem/boylamı 14 ondalıkla yazar.
  1e-8 m sınırı 40 000 km yarıçapta bir çift duyarlık ulp'sinin (7,45e-9 m)
  hemen üstündedir; yine de formül veya dal hatasını yakalar. Uzaklığı 1e9 m'yi
  aşan satırlarda (1e200–1e300 m) 1e-8 m mutlak yükseklik sınırı sayının
  kendi ulp'sinin altında kalır, bu yüzden o satırlarda yükseklik için
  1e-15·|h| bağıl sınırı kullanılır; enlem/boylam ve diğer satırların sınırı
  değişmez. Ölçülen en büyük mutlak fark iki dilde 7,45e-9 m, en büyük
  enlem/boylam farkı 2,84e-14°'dir. 1e-11° sınırı yuvarlanmış CartConvert
  çıktısındaki 1e-14° çözünürlüğün üstündedir.
- **Yakınsama 1e-11°, ölçek 1e-13.** `check_projection_vectors.py`
  `grid-factors.csv`'nin her satırını 50 basamaklı ondalık aritmetikle ve seri
  kullanmadan (karmaşık enlemle) yeniden hesaplar. En büyük fark yakınsamada
  5,0e-14°, ölçekte 9,8e-16'dır; yakınsama farkının çoğu GeoConvert'in 13 ondalıklı
  yazımıdır. Sınır bunun yüz katından geniştir. Yakınsama bir yöndür: 180° ile
  −180° aynıdır, fark 360°'ye göre alınır. Kutupta yakınsama GeographicLib'deki
  gibi kuzeyde boylam, güneyde boylamın ters işaretlisidir. Sıfırın işareti
  sözleşmenin parçası değildir.
- **Yerel çerçeve: 1e-8 m.** Aynı denetimde CartConvert'in en büyük hatası ileride
  3,5 nm, terste 4,2 nm'dir: yer merkezli koordinatın `double` adımı 0,9 nm'dir ve
  hesapta birkaç kez yuvarlanır. Bu yüzden dosya 1e-8 m'den dar bir sınır taşımaz.
  Ters satırlarda sınır derece değil, yer mesafesidir (boylam farkı enlemin
  kosinüsüyle çarpılır) ve yükseklikle birlikte alınır; kutupta boylam serbesttir.
  Uzaklık 0–1000 km, yükseklik −500 m–100 km'dir. PROJ'un yer merkezliden enlem ve
  yüksekliğe dönüşümü yaklaşıktır: aynı satırlarda 100 km yükseklikte 0,13 mm'ye kadar
  ayrılır; bu yönde referans olarak kullanılmaz.
- **Türkiye projeksiyonları: 1e-8 m.** `cs2cs` çıktısının 50 basamaklı hesaptan en
  büyük farkı 2,7 nm'dir. İleri satırlarda alanın dört köşesi tamdır. Ters
  satırların girdisi milimetreye yuvarlanmış ızgara değeridir ve alanın sınırından
  en az 1e-7° içeridedir; böylece yuvarlama noktayı alanın dışına çıkarmaz.
- **PROJ ile WGS 84: 1e-8 m.** `wgs84-proj.csv` yalnız PROJ'un ileri yönünü taşır:
  50 basamaklı hesaptan en büyük farkı 4,3 nm'dir. PROJ'un kendi ters dönüşümü bu
  sınırı taşımaz: aynı satırlarda yer merkezliden dönüşte 0,12 mm'ye (97 km
  yükseklikte), UPS'te 60 nm'ye (80°G yakınında) kadar ayrılır. Bu yüzden ters yön,
  aynı satırların tersinden okunmasıyla denetlenir. İki çekirdeğin en büyük farkı ileride 4,2 nm, terste 4,7 nm'dir.
- **UTM/UPS/MGRS: 1e-8 m.** GeographicLib 6. derece Krüger serisini kullanır
  (Karney 2011; merkez meridyenden 3900 km içinde 5 nm doğruluk). Çekirdekler aynı
  seriyi uygular; ölçülen en büyük fark iki dilde 4,7 nm'dir. Eski 1 µm sınırı
  seri katsayısı hatalarını kaçırıyordu: denenen üç yanlış katsayı noktayı 42, 78 ve 196 nm
  kaydırıyordu ve artık yakalanır. n⁶ terimlerindeki ve bazı n⁵ ters dönüşüm
  terimlerindeki hatanın etkisi 8 nm'nin altındadır, bu sınırla görülmez. Aynı sınır EPSG:3857 için de geçerlidir. Enlem/boylam farkları, yerel küresel ölçekle (1°≈111,32
  km) metreye çevrilir; bu çevrimin %1'lik yaklaşıklığı hata miktarının kendisine
  uygulanır, sonuca değil.
- **Jeodezik: 1,5e-8 m.** Çekirdekler Karney'nin (2013) algoritmasını uygular:
  GeographicLib `Geodesic` ve `GeodesicLine` sınıflarının altıncı derece serisi,
  ters çözümde Newton + bisection; eski kuadratik çözüm, shooting veya kesim
  bölgesi yedeği yoktur. 500.000 satırlık `GeodTest` kümesinde en büyük ters mesafe farkı
  JavaScript ve Java'da 1.12e-8 m, ters azimutun uç noktayı kaydırdığı en büyük
  mesafe iki dilde 7.53e-8 m, doğrudan uç nokta farkı JavaScript'te 1.00e-8 m,
  Java'da 1.27e-8 m ölçüldü (`docs/GEODESIC_VALIDATION.md`, 27 Aralık 2026);
  `geodtest-sample.csv` bu yüzden 1e-7 m sınırıyla okunur. `GeodSolve`'dan üretilen
  dört dosyada en büyük fark mesafede 7,5 nm, azimutta 9,2 nm, doğrudan konumda
  7,0 nm'dir ve sınır 1,5e-8 m'dir. Eski 1e-7 m sınırı bir seri katsayısının
  yanlışını kaçırıyordu: C1' serisinin altıncı katsayısı sıfır yapılınca konum en çok
  60 nm kayar. Bunu gösteren 55 satırın hepsi, bunun için eklenen f = 0,0099
  elipsoidindedir.
- **Azimut ölçütü.** Azimut hatası derece olarak değil, jeodeziğin uç noktasını
  yana kaydırdığı mesafe olarak ölçülür: `|m12| × Δα` (m12 = indirgenmiş uzunluk,
  `GeodSolve -f` çıktısı). Bu ölçüt çok kısa hatlarda (derece cinsinden azimut
  anlamsızlaşır) ve antipoda yakın hatlarda (uç nokta azimuta duyarsızlaşır)
  fiziksel olarak doğru ölçüdür. Tolerans mesafeyle aynıdır.
- **Azimut boş bırakılan satırlar.** Birden fazla en kısa jeodezik varsa azimut
  tanımsızdır ve dosyada boştur: çakışan noktalar, kutup uçları, tam antipodlar ve
  en kısa yolu ekvatordan ayrılan iki ekvator noktası (yolun ekvatora göre aynı
  uzunlukta bir ayna görüntüsü vardır). Bu kural geometriden gelir; test edilen
  kodun çıktısına bakılmadan uygulanır. Mesafe bu satırlarda da zorunludur. Bu
  dosya kuralı `ambiguous` alanıyla aynı değildir: `ambiguous` yalnız
  `lat1 + lat2 == 0` iken ve kutup çifti, tam antipod veya
  `|lon12| - lonCut > 1e-9°` koşullarından biri sağlanınca `true` olur
  (`f < 0` için yalnız ilk ikisi); benzersiz ama antipoda yakın bir yol
  `ambiguous` değildir. Kesin tanım `packages/core-js/README.md` ve
  `packages/core-java/README.md` içindedir.
- **Uzunluk ve alan sütunları.** Hepsi satırın `toleranceMetres` değerinden
  veya yuvarlamadan türetilir: `arcDegrees` için
  `toleranceMetres / (a · 1°)`, `reducedLengthMetres` için `toleranceMetres`,
  `geodesicScale12/21` için `toleranceMetres / a`. `areaSquareMetres` için
  doğrudan problemde 0,25 m² (Dünya'daki en büyük |S12| = c²π ≈ 1,3e14 m²'nin
  16 ulp'si); ters problemde `0,25 m² + c² · 1e-8 m / |m12|`. Ters çözücü alp1'i
  ancak (uç nokta gürültüsü) / |m12| kadar belirler ve S12 yaklaşık
  c² · Δalp1 kadar kayar; 1e-8 m ölçülen uç nokta gürültüsünün on katıdır. Bu
  nedenle antipoda yakın hatlar (küçük |m12|) azimutları gibi daha geniş bir
  alan toleransı alır. Ölçülen en büyük farklar: WGS 84 ters S12 5,25 m²
  (`near-antipodal-0087`), çok elipsoitli ters 1495 m²
  (`SPHERE-near-antipodal-094`, m12 = 30,9 m), doğrudan 0,047 m²; a12
  ≤ 5,7e-14°, m12 ≤ 5,1e-9 m, M12/M21 ≤ 6,7e-16 (iki dil).

## Bilinçli politika farkları ve atlanan satırlar

`manifest.json` içindeki `skipped` alanı her atlanan satır sınıfını sayısıyla
listeler.

- **Zorlanmış UTM zonu.** Kütüphane de GeographicLib gibi 6° kuralı uygulamaz,
  doğu ve kuzey değerinin aralığına bakar; ayrıca 80°G–84°K sınırını uygular
  (sonraki madde). Vektörler ±6° ile sınırlıdır.
  GeoConvert'in 1000 km dışında kaldığı için reddettiği zorlanmış zon satırları
  (78) atlanır.
- **UTM'nin kutup sınırı.** İleri ve ters dönüşüm 80°G–84°K dışındaki UTM
  değerini reddeder (terste 1 mm pay: metin milimetreye yuvarlanır). Merkezi bu
  sınırın dışına düşen iri MGRS karesinin `utmUps` metnini UPS olarak yazar
  (`48XWU`). GeoConvert ikisinde de UTM zonunu sürdürür.
- **Geodezik ters problem.** Toleranslar GeographicLib 2.8'dendir. Ekvatora
  nanometreler uzaklıktaki neredeyse karşılıklı noktalarda sonuç 2.7'den 0,2 mm
  kadar ayrılır; doğrudan problem yeni değeri doğrular (kapanış 13 nm).
- **GEOREF hassasiyet 1** (10 dakikalık hücre, eksen başına 1 hane) GeographicLib'de
  yoktur; bu hassasiyet için referans vektör yoktur. GeographicLib'in `prec ≥ 2`
  değeri bu kütüphanedeki hassasiyetle aynı hane sayısıdır.
- **GEOREF boylam +180°.** GeographicLib 2.7 `Georef::Forward` boylam tam +180
  iken boş kod döndürür; bu 30 satır atlanır. Kütüphane +180°'yi −180° ile aynı
  hücreye koyar (GARS ve MGRS'teki GeographicLib davranışıyla tutarlı).
- **MGRS kesme kenarı.** Bir kesme sınırına 1 µm'den yakın (ama tam üstünde
  olmayan) noktaların beklenen hanesi 1 µm doğrulukta belirsizdir; üretici bu tür
  satırları atlar. Bu sürümde böyle satır yoktur. Aynı nedenle, derece olarak
  verilen ve tam bir metre çizgisine düşen nokta JavaScript ile Java'da komşu
  1 m karelere yazılabilir: iki dilin `sin`/`cos` sonuçları son bitte ayrılır.
  UTM/UPS veya MGRS olarak girilen değerde MGRS haneleri ayrılmaz; tam bant
  ya da hücre sınırındaki noktada bant harfi, GARS ve GEOREF ayrılabilir.
- **`formattedX` / `formattedY`** 8 ondalıkla yazılır; son hane iki dilde
  birkaç birim (birim 10 nm) ayrılabilir. 16 000 km'lik bir değerde `double`'ın
  kendi adımı 1,9 nm'dir.

## Kesin uzunluk sözleşmesi

Uzunluk dönüşümünün değişmez değeri metre cinsinden indirgenmiş bir kesirdir.
JavaScript nesnelerinde hesap `bigint` ile yapılır; süreçler ve diller arasında
ise JSON güvenli biçim kullanılır:

```json
{
  "numerator": "1",
  "denominator": "1852"
}
```

`exactValue` hedef birimdeki kesin değeri, `exactMetres` aynı fiziksel
uzunluğun metre cinsinden değişmez değerini ve `exactFactor` kesin dönüşüm
oranını taşır. Payda her zaman pozitif, kesir indirgenmiş ve iki alan da onluk
tam sayı metnidir.

`value` yalnız gösterim içindir. `exactDecimal` false ve `rounded` true ise bu
metni sonraki hesap için kullanmak bilgi kaybettirir; zincirleme dönüşümlerde
`exactValue` veya `exactMetres` kullanılmalıdır. Yuvarlama modu `HALF_UP`,
`precision` aralığı 0–60'tır.

Yüksek hassasiyetli veya ondalıklı girdiler JSON/JavaScript Number olarak
verilmemelidir. Kesinlik için ondalık metin ya da JSON kesri kullanılmalıdır.
Bir kesir bileşeni en fazla 4096 onluk basamak, ondalık üs ise -1000 ile +1000
arasındadır.
