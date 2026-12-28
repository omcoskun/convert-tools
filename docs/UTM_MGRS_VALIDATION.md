# UTM / UPS / MGRS / GARS / GEOREF doğrulama raporu

Kayıt tarihi: 13 Kasım 2026. Referans: GeographicLib 2.7 (`GeoConvert`,
`TransverseMercatorProj`, `PolarStereographic`, `GARS`). Vektörlerin nasıl
üretildiği ve toleransların gerekçesi için `contracts/README.md`'ye bakın.

## Ne değişti

| Konu | Eski davranış | Yeni davranış |
|---|---|---|
| Transverse Mercator | Kesik seri + ters dönüşümde sayısal türevle "düzeltme" | Karney (2011) 6. derece Krüger serisi, ileri ve ters; düzeltme döngüsü yok |
| Seri katsayıları | — | α ve β (Denk. 35, 36) ile A (Denk. 29), arXiv:1002.1417v3 PDF'inden tek tek kontrol edildi |
| Açı fonksiyonları | `Math.sin(x * π/180)` | GeographicLib `sincosd`, `atan2d`, `tand`, `AngDiff`; 90°'nin katlarında tam sonuç |
| Konformal enlem | Yaklaşık | GeographicLib `taupf` / `tauf` (Newton, 5 adım) |
| Standart zon, +180° | Zon 60 | Zon 1 (GeographicLib `StandardZone`) |
| MGRS zon yazımı | Tek haneli zon "1HEU" | Her zaman iki hane "01HEU"; tek haneli giriş hâlâ çözülür |
| MGRS basamakları | Metre üzerinden kesme | Önce mikrometreye taban, sonra kesme (GeographicLib ile aynı) |
| MGRS bant kontrolü | Çözülen nokta bandın ±1° içindeyse kabul | GeographicLib `UTMRow`: kare banda düşemiyorsa hata |
| UPS ters dönüşüm alanı | Dikdörtgen sınır | 60° enlem çemberi (+1 µm) |
| EPSG:327xx ekvatorda | Kuzey sayılıp 0 m northing | 10 000 000 m false northing |
| GARS, +180° | Bant 720 | Bant 001 (GeographicLib `GARS::Forward`) |
| GEOREF basamakları | Dakika değerine `+1e-10` eklenip kesiliyordu | GeographicLib `Georef::Forward` tamsayı algoritması (1e-9 dakika birimi) |

## Düzeltme öncesi ve sonrası (aynı vektör dosyaları)

Düzeltme öncesi değerler, `e5c5247` commit'indeki kodun bu aşamadaki vektör
dosyalarıyla çalıştırılmasından alındı. JS ve Java aynı sonuçları verdi.

| Kontrol | Satır | Önce: en büyük hata | Önce: kalan satır | Sonra: JS | Sonra: Java |
|---|---:|---:|---:|---:|---:|
| UTM/UPS ileri | 5806 | 3,473 mm (+8 satır hata fırlattı) | 4633 | 4,662 nm | 4,662 nm |
| UTM/UPS ters | 2966 | 4,244 m | 2341 | 4,746 nm | 4,746 nm |
| MGRS kodlama (birebir metin) | 15360 | — | 2064 | 0 | 0 |
| MGRS çözme, kare merkezi | 4225 | 1508 m | 3234 | 3,164 nm | 3,164 nm |
| EPSG:326xx | 212 | 0,956 mm | 610 (tüm CRS) | 2,816 nm | 2,816 nm |
| EPSG:327xx | 212 | 10 000 km (ekvator) | ↑ | 3,268 nm | 3,268 nm |
| EPSG:5041 | 215 | 2,328 nm | ↑ | 1,863 nm | 1,317 nm |
| EPSG:5042 | 215 | 2,083 nm | ↑ | 2,083 nm | 2,083 nm |
| EPSG:3857 (27 Aralık 2026, 60 basamaklı referans) | 504 | 14,90 nm | ↑ | 4,17 nm | 4,17 nm |
| CRS gidiş-dönüş | 1358 | — | ↑ | 4,746 nm | 4,746 nm |
| GARS kodlama | 3072 | — | 6 | 0 | 0 |
| GARS merkezi (en çok boylamda) | 3072 | 2,842e-14° | — | 2,842e-14° | 2,842e-14° |
| GEOREF kodlama | 3590 | — | 101 | 0 | 0 |

UTM/UPS ileri ve MGRS kodlama dosyalarına sonradan satır eklendi (bugün 5809 ve
15 378). 27 Aralık 2026'da 1.2.0 koduyla (`be369a4`) bütün satırlar yeniden
çalıştırıldı: iki dilde de "sonra" sütunlarındaki değerler çıktı. GARS satırı
28 Aralık 2026'da yeniden ölçüldü: önceki ölçüm boylam farkını yuvarladığı için
yarısını gösteriyordu.

GARS ve GEOREF satır sayıları, sonradan eklenen hücre sınırı vektörlerini
içerir; GEOREF'in 101 hatalı satırı bu vektörlerle bulundu (aşağıda 6. madde).
Geodezik kontroller değişmedi (geodezik motora dokunulmadı; bkz.
`GEODESIC_VALIDATION.md`).

## PROJ ile karşılaştırma

Yukarıda EPSG:3857 dışındaki beklenen değerler GeographicLib'dendir.
`wgs84-proj.csv` UTM, UPS ve ECEF'i ikinci bir kaynakla, PROJ 9.9.0 ile denetler: Türkiye'de 300 ve
dünyada 200 UTM noktası, 100 UPS noktası, 200 ECEF noktası. İki dilde en büyük fark
ileride 4,2 nm, terste 4,7 nm'dir.

## Zon kenarı ölçümü (başlangıç ölçümünün tekrarı)

`docs/BASELINE.md`'deki yöntemle: zon 36, 80°G–84°K, merkez meridyenden ±6°,
referans `TransverseMercatorProj -l 33 -k 0.9996 -p 10` (kesin TM).

| Merkez meridyene uzaklık | Önce ileri | Önce ters | Sonra ileri | Sonra ters |
|---|---:|---:|---:|---:|
| ≤ 3° | 0,956 mm | 0,952 mm | 7 nm | 5 nm |
| 3°–4,5° | 1,572 mm | 1,436 mm | 6 nm | 6 nm |
| 4,5°–6° | 11,487 mm | 4,780 mm | 6 nm | 6 nm |

28 Aralık 2026'da 1.2.0 koduyla (JavaScript, `be369a4`) 1/8° boylam ve 1° enlem
aralıklı 14.507 noktada yeniden ölçüldü. İleri/ters en büyük fark sırasıyla
6,5/6,3 nm, 5,6/6,4 nm ve 5,6/6,3 nm'dir; UTM ızgarasının dışına düşen 1498
nokta `OUTSIDE_UTM_DOMAIN` verdi. Bu farkın çoğu referansındır: aynı noktalarda
48 basamaklı aritmetiğe göre kütüphane ileride en çok 4,1 nm,
`TransverseMercatorProj` 5,2 nm ayrılır.

Ankara (39.933365, 32.859742): `GeoConvert -u -p 9` →
`36n 488015.987782238 4420370.843637543`; kod →
`488015.98778223846 4420370.843637543`. Eski kodun 0,139 mm farkı kapandı.

Hedef ≤ 1 µm idi; ölçülen en büyük fark vektörlerde 4,7 nm, bu zon kenarı
ızgarasında 7 nm'dir.

## Bulunan kök nedenler

1. **Seri ve sayısal türev.** Eski ters dönüşüm kendi ileri dönüşümüne doğru
   yakınsıyordu; gidiş-dönüş testi geçerken gerçek konum milimetre (zon
   kenarında metre) düzeyinde yanlıştı. Merkez meridyenden çok uzak MGRS
   karelerinde (ör. `24XST0308180498`: 82,66°K, 68,02°B; merkez meridyenden
   ~397 km) sapma 1508 m'ye çıkıyordu; Krüger serisi 3900 km'ye kadar 5 nm
   içinde kalır.
2. **MGRS bant kontrolü.** ±1° toleranslı kontrol, GeoConvert'in reddettiği
   kareleri (ör. `32NQQ7070975688`, `26PJD`, `54JSV20`) kabul ediyordu.
3. **Ekvatorda yarıküre.** `utmForward` yarıküreyi her zaman enlemin
   işaretinden seçiyordu; EPSG:327xx'te 0° enlem 10 000 km kayıyordu. Artık
   CRS katmanı yarıküreyi açıkça veriyor; ekvator her iki yarıkürede
   yazılabilir, diğer enlemler yarıküreyle uyuşmazsa hata verilir.
4. **Derece trigonometri.** `sin(-180°)` sıfır çıkmadığı için UPS'te
   antimeridyen üzerindeki nokta yanlış doğu/batı bandına düşüyordu.
5. **+180° boylam.** Zon ve GARS bandı GeographicLib'den farklıydı.
6. **GEOREF yuvarlama payı.** Kodlayıcı dakika değerine `1e-10` ekleyip
   kesiyordu; dakika çizgisinin 1e-12° (~0,1 mm) altındaki nokta bir sonraki
   hücreye yazılıyordu (ör. `QJCK0000` yerine `QJCK0101`). JS ve Java aynı 101
   satırda başarısızdı; artık GeographicLib'in tamsayı algoritması kullanılıyor.

## Komutlar

```bash
node contracts/tools/generate-vectors.mjs          # vektörleri yeniden üretir (~2 s)
npm run test:core                                  # JS testleri
npm run test:java                                  # javac + Java test sınıfları
```

13 Kasım 2026'da 62 JS testi ve 3 Java test sınıfı vardı. 1.2.0'da
(27 Aralık 2026) 198 JS testi ve 11 Java test sınıfı vardır; hepsi geçti.

## UTM alanı (ızgara tanımlı)

UTM artık iki yönde de aynı alanla tanımlıdır: alan merkez meridyenden 6°
değil, seçilen zonun ızgarasıdır (GeographicLib ile aynı).

| Yön | Kural | Hata |
|---|---|---|
| İleri | Enlem −80°…84° dışında (1e-9° pay); nokta zon ızgarasının dışına düşerse: doğu 0…1 000 000 m, kuzey 0…10 000 000 m (1e-6 m pay) | `OUTSIDE_UTM_DOMAIN` |
| Ters | Izgara dışında (aynı 1e-6 m pay) | `GRID_COORDINATE_OUT_OF_RANGE` |
| Ters | Sonuç enlemi −80°…84° dışında (1e-8° pay, yaklaşık 1,1 mm) | `GRID_COORDINATE_OUT_OF_RANGE`, "UTM grid point is outside 80°S to 84°N." |
| MGRS çözme | Enlem sınırı denetlenmez (`latitudeLimit: false`); bant denetimini MGRS'in kendi kuralı yapar | — |

Paylar: `UTM_LATITUDE_SLACK = 1e-9` (°), `UTM_INVERSE_SLACK = 1e-8` (°) ve
`UTM_GRID_SLACK = 1e-6` (m). Ters paydaki fark, milimetreyle yazılmış bir sınır
noktasının sınırı 0,5 mm'ye kadar aşabilmesindendir. `utmForward` yarıküre
denetiminde 1e-9° pay kullanır; `transformCrs` ise ekvatorun öbür yanındaki
noktayı paysız reddeder (EPSG:32636'ya −1e-10° enlem: `OUTSIDE_UTM_DOMAIN`).
Izgara
denetimi tek bir yardımcıda (tüm koşulların birleşimi) yazılmıştır; böylece
NaN ve sonsuz değerler de reddedilir.

Notlar:

- GEOTRANS, MGRS basamaklarını kesmeden önce 0,499 mm ekler; bu kütüphane
  GeographicLib gibi tam olarak keser.
- Tek haneli zon (`4QFJ…`) girdide kabul edilir; çıktıda zon her zaman iki
  hanelidir.
- Zon 31 kuzeyde `(20°K, 2°B)`: eski ileri dönüşüm doğu −23 538,687 m
  üretiyor, ters dönüşüm bunu reddediyordu. Artık ileri dönüşüm de
  `OUTSIDE_UTM_DOMAIN` verir; iki yön de reddeder.
- Zon 31 kuzeyde doğu 1000 m, kuzey 8 900 000 m: eski ters dönüşüm boylam
  −21,6° veriyor, ileri dönüşüm 6° kuralıyla reddediyordu. Artık ileri
  dönüşüm kabul eder ve ızgara noktasını 1e-6 m içinde geri verir.

