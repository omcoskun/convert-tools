# Değişiklik günlüğü

Bu dosya `@omcoskun/convert-tools` (JavaScript) ve `io.github.omcoskun:convert-tools` (Java) için ortaktır; iki çekirdek aynı sürüm numarasını taşır.

## Yayımlanmamış

1.2.0'da çalışan bir çağrı aynı değeri ve aynı metni verir. İstisnalar ilk iki
başlıktadır: güney yarım kürenin UTM metni ve `fromUtmUps`'ta `S` harfi,
JavaScript'te `decodeMgrs` sonucundan yazılan MGRS ve UTM metni,
JavaScript'te noktadaki `crs` alanının denetlenmesi, Java modül adı ve uzayan
listeler.

### Çıktısı veya kabulü değişenler

- **Güney yarım kürenin UTM metni** (iki dil). `utmUps` artık `21S  400357.344 E …`
  yerine `21south  400357.344 E …` yazar (GeoConvert'in `-l` seçeneğindeki yazım).
  `21S`, S enlem bandı (32°–40° kuzey) diye de okunur: aynı sayılar `fromUtmBand`'da
  hata vermeden 10.000 km uzaktaki noktayı veriyordu. Bütün güney noktalarında
  geçerlidir. Kuzey (`36N  …`) ve UPS (`UPS S  …`) metinleri değişmedi. Bu metni
  ayrıştıran kod `south` kelimesini de tanımalıdır; yalnız `S` harfine bakan kod
  güneyi kuzey sayabilir.
- **`fromUtmUps`'ta tek `S` harfi** (iki dil). Aynı sayılar S bandına da uyuyorsa
  yeni `AMBIGUOUS_HEMISPHERE` kodunu verir. Haritadaki `36S 304024 4085894`
  (Antalya, 36,90° kuzey) önceden hata vermeden 53,34° güney okunuyordu. Güney yarım
  kürede yalnız yaklaşık 50°–58° arası (Falkland, Patagonya'nın güneyi) etkilenir;
  başka yerde `S` yine güneydir. Güney için her zaman `"south"` yazın; haritadaki bant harfi
  için `fromUtmBand` kullanın.
- **`decodeMgrs` sonucundan yazılan metin** (JavaScript).
  `coordinateResults(decodeMgrs(kod), hassasiyet)` MGRS ve UTM/UPS metnini artık,
  `fromMgrs` sonucunda olduğu gibi, karenin kendi ızgara değerinden yazar. Önceden
  enlem ve boylam yeniden izdüşürülüyordu. Değişen durumlar:
  - Koddan ince hassasiyet: 40.000 rastgele kodun %57'sinde komşu kare yazılıyordu.
    `36SVK82`, 1 km olarak: önceden `36 S VK 84 24`, şimdi `36 S VK 85 25`.
  - `decodeMgrs(kod, false)` ile alınan köşe, her hassasiyette: kodların %56'sında
    komşu kare yazılıyordu. `36SVK82`, 10 km olarak: önceden `36 S VK 8 1`, şimdi
    `36 S VK 8 2`.
  - Merkezi veya köşesi komşu zona taşan kare (kodların yaklaşık %2'si): kodun zonu
    korunur. `31UGU`: önceden `32 U LD`, şimdi `31 U GU`; `utmUps` metni de öyle.

  Öbür durumlarda ve `dd`, `dms`, `ddm`, `gars`, `georef` metinlerinde değişen bir şey
  yoktur.
- **Yanında `zone`, `north`, `easting`, `northing` taşıyan her nokta** (JavaScript).
  Bu değerler noktanın standart zondaki koordinatlarıysa `coordinateResults` MGRS
  hanelerini onlardan yazar: 485000, 4425000 için önceden `84999 24999`, şimdi
  `85000 25000`. Zonu veya metresi sonradan geçersiz bir değerle değiştirilmiş
  `decodeMgrs` sonucu `INVALID_ZONE` veya `GRID_COORDINATE_OUT_OF_RANGE` verir;
  önceden bu alanlara bakılmıyordu.
- **`coordinateResults` noktadaki `crs` alanına bakar** (JavaScript).
  `EPSG:4326` veya `EPSG:4979` değilse `UNSUPPORTED_CRS` verir; önceden alan yok
  sayılıyordu ve ED50 noktası WGS 84 gibi yazılıyordu. `"WGS84"` gibi serbest bir
  etiket de reddedilir. `crs` alanı olmayan nokta için değişen bir şey yoktur. Adlı
  nokta alan yeni çağrılar da aynı kurala uyar.
- **Java modül adı** artık sabittir: `io.github.omcoskun.converttools`. Önceden
  jar'ın dosya adından geliyordu (`convert.tools`). `module-info.java`
  kullanıyorsanız `requires` satırını değiştirin; classpath'te fark yoktur.

### Uzayan listeler: birimler, `convertToAll` ve hata kodları

- **24 yerine 26 hata kodu vardır.** `ERROR_CODES` ve Java'daki `ErrorCode` listesinde
  `AMBIGUOUS_HEMISPHERE`, `INVALID_HEMISPHERE`'den sonra; `INVALID_UTM`,
  `INVALID_MGRS`'ten önce gelir. Java'da `default` dalı
  olmayan bir `switch` ifadesi yeniden derlenirken bu kodları da ister.
- **Uzunlukta 9 yerine 12 birim vardır.** `us-survey-foot`, `fathom` ve
  `data-mile` listenin sonundadır. `convertToAll(değer, "length", birim)` bu
  yüzden 8 yerine 11 satır döndürür; eski satırların değeri ve sırası değişmedi.
  `getCategory("length").units` ve Java'da `UnitCatalog.length().units()` da uzadı.
- **İkinci kategori vardır.** `UNIT_CATEGORIES` ve `UnitCatalog.categories()`
  artık `length` ve `angle` içerir.
- Satır veya kategori sayısını sabit sayan, ya da listenin tamamını ekrana basan
  kodu denetleyin. Varsayılan birimler değişmedi.

### Eklenenler

- **Tek parça UTM metni.** `fromUtmText("36N 304024 4085894")`; Java'da
  `Coordinates.fromUtmText`. Zon, yarım küre, doğu ve kuzeyi tek metinden okur:
  `21south …`, `UPS N …`, `utmUps` çıktısı ve tek anlamlı bant harfi (`35T …`). `36S`
  iki anlama uyuyorsa `AMBIGUOUS_HEMISPHERE`, bu sıraya uymayan metin yeni
  `INVALID_UTM` kodunu verir. Geçersiz zon, harf veya sayının kodu `fromUtmUps` ve
  `fromUtmBand`'dakiyle aynıdır.
- **`fromUtmUps` kelime de alır:** `"north"` ve `"south"`, büyük veya küçük harfle.
  `N` ve `S` de geçerlidir.
- **Yakınsama ve ölçek.** `gridFactors({ latitude, longitude }, { zone })`;
  Java'da `UtmUps.gridFactors`. UTM ve UPS'te grid kuzeyinin gerçek kuzeyden
  açısını ve nokta ölçeğini verir.
- **Yerel çerçeve.** `createLocalFrame(başlangıç)`; Java'da `LocalFrame.at`.
  Enlem/boylam/yükseklik ve ECEF ile doğu-kuzey-yukarı (ENU) veya
  kuzey-doğu-aşağı (NED) metreleri arasında iki yönde çevirir. `height`
  zorunludur. JavaScript'te noktaların `crs` alanı WGS 84'ün değilse
  `UNSUPPORTED_CRS` verir.
- **Yeni birimler.** Uzunluk: ABD ölçme ayağı (1200/3937 m), kulaç (1,8288 m),
  veri mili (1828,8 m). Açı: derece, yay dakikası, yay saniyesi, NATO milyemi
  (tam tur 6400), gon, tam tur. Radyan yoktur; oranı irrasyoneldir.
- **Türkiye modülü.** `@omcoskun/convert-tools/turkiye`
  (`transformTurkiyePoint`, `getTurkiyeCrs`, `TURKIYE_CRS_CODES`); Java'da
  `coordinates.turkiye.TurkiyeCrs`. TUREF ve ED50'nin 36 EPSG kodu ile WGS 84.
  TUREF ile WGS 84 eşit sayılır ve sonuç bunu 1 m doğrulukla bildirir; ED50 başka
  datuma çevrilmez. Dilim numarası taşıyan sağa değer koda uymazsa reddedilir.
- **Adlı nokta.** `encodeMgrs`, `encodeGars`, `encodeGeoref`, `utmUpsForward` ve
  `geodeticToEcef` tek bir `{ latitude, longitude }` nesnesi de alır
  (`geodeticToEcef` için isteğe bağlı `height`); enlem ile boylamın sırası
  karışmaz. `encodeMgrs(fromUtmUps(…))` girilen metreyi korur ve
  `coordinateResults` ile aynı kodu verir. Java'da yeni aşırı yüklemeler:
  `Mgrs.encode(CoordinateSource, int)`, `UtmUps.forward(CoordinatePoint)`,
  `Geocentric.geodeticToEcef(CoordinatePoint)` ve `(GeodeticCoordinate)`; başka bir
  elipsoit için `geodeticToEcef(GeodeticCoordinate, Ellipsoid)` ve
  `ecefToGeodetic(GeocentricCoordinate, Ellipsoid)`.
- **Adlı koordinatlarla CRS dönüşümü.** `transformPoint(nokta, hedef)`; Java'da
  `CrsPoint` ve `CrsTransformer.transform(CrsPoint, String)`. Yükseklikli
  EPSG:4979 ve ECEF (EPSG:4978) de kaynak ve hedef olabilir. Yüksekliği olmayan
  nokta üç boyutlu sisteme dönüştürülmez. Elipsoidin 100 km'den fazla altındaki
  nokta (kilometre yazılmış ECEF, `0, 0, 0`) iki boyutlu sisteme çevrilmez.
  JavaScript'te noktanın `zone` ve `north` alanları koda uymazsa `INVALID_ARGUMENT`
  verir: `utmUpsForward` sonucunu yanlış zonun koduyla etiketlemek noktayı 6°
  kaydırırdı.
- **CRS listesi.** `SUPPORTED_CRS_CODES` (126 kod), `isSupportedCrs`, `getCrs`;
  Java'da `CrsTransformer.SUPPORTED_CRS_CODES`, `isSupported`, `describe`. Ad,
  eksen sırası, birim, datum ve kullanım alanı EPSG v13.102'dendir.
- **TypeScript tipleri** npm paketinin içindedir; `import` ve `require` için ayrı
  ayrı çözülür.
- Java'da `coordinates.core` paketi, `CrsCatalog` ve `Mgrs.gridOf` herkese açık
  görünür ama yalnız kütüphanenin içindir
  ([Java belgesi](../core-java/README.md#bütün-sınıflar)).
- `THIRD_PARTY_NOTICES.md`: GeographicLib'den port edilen kodun listesi, MIT
  lisans metni ve EPSG veri setinin kaynağı. npm paketinde ve jar'da bulunur.
- `docs/KNOWN_LIMITATIONS.md`: kapsam dışı durumlar ve doğruluğun bittiği yerler.
- `docs/CRS_SUPPORT.md`: desteklenen kodlar, işlemler ve doğrulukları;
  desteklenmeyenler ve nedenleri.

### Hata kodu değişenler

Bu çağrılar 1.2.0'da da reddediliyordu; yalnız kod değişti.

- **Java `Geodesic.direct`.** Sonlu olmayan azimut veya mesafe (`NaN`, `Infinity`)
  JavaScript'teki gibi `INVALID_NUMBER` verir; önceden `INVALID_ARGUMENT`. Eksi
  mesafe yine `INVALID_ARGUMENT`'tır.
- **JavaScript.** Adlı nokta alan beş fonksiyona ilk değer olarak nokta
  olmayan bir nesne verilirse kod `INVALID_ARGUMENT`'tır (önceden
  `INVALID_NUMBER` veya `LATITUDE_OUT_OF_RANGE`).
- `convertUnits` ve `convertToAll`, metne çevrilemeyen kategori kimliğinde
  `TypeError` yerine `UNKNOWN_UNIT_CATEGORY` verir (JavaScript).

### Hızlananlar

Hızlandırma hiçbir sonucu değiştirmez: sayılar 1.2.0 ile bit düzeyinde, metinler ve
hata kodları harfi harfine aynıdır. Oranlar eski ve yeni kod aynı süreçte sırayla
ölçülerek bulundu (Node.js 26, JDK 21, Apple silikon).

- **JavaScript.** `sampleGeodesicPath` 400 parçada 10 kat, `directGeodesic` 2,4
  kat, `inverseGeodesic` ve `measureGeodesicPolyline` 1,8 kat, `transformCrs`
  1,6–2,4 kat hızlandı.
- **Java.** `Coordinates.results` 7 kat; DMS, DDM, NMEA, GARS ve GEOREF yazımı 9–16
  kat; MGRS yazımı 3 kat; `CrsTransformer.transform` 2 kat;
  `Geodesic.samplePath` 101 noktada 2,4 kat; birim dönüşümü 1,8 kat hızlandı.
- **Yavaşlayan (Java).** `Geodesic.direct` WGS 84'te 1,3 kat hızlandı, başka bir
  elipsoitte ise yaklaşık %10–15 yavaşladı.

### Düzeltilenler

- Hane sınırını aşan çok büyük bir `BigInt` veya `BigInteger` hemen reddedilir.
  Önceden sayı önce ondalık metne çevriliyordu: 12 MB'lık bir sayı JavaScript'te 7,
  Java'da 40 saniye sürüyordu. Hata kodu ve ileti aynıdır.
- Java `Geodesic.measurePolyline`, `LinkedList` gibi sırayla okunan listelerde
  nokta sayısının karesiyle yavaşlıyordu (100.000 nokta 7,4 s; şimdi 0,06 s).
- Java `Geodesic.samplePath`, ara uzaklık sayı aralığını aştığında
  `LATITUDE_OUT_OF_RANGE` yerine JavaScript gibi `INVALID_NUMBER` verir. Yalnız
  yarıçapı 1e307 m dolayındaki elipsoitlerde görülür.
- JavaScript jeodezik fonksiyonlarında basıklığı `-0` olan bir elipsoitle yapılan
  çağrı, sonra basıklığı `0` olanla alınan sıfır boylamın işaretini
  değiştirebiliyordu.
- `fromNmea` ve `parseNmea`, yüz milyondan fazla virgül içeren bir metinde süreci
  bellek hatasıyla kapatmak yerine `INVALID_ANGLE` verir (JavaScript).

### Belgeler ve testler

- `contracts/tools/benchmark.mjs` (JavaScript) ve `CoreBenchmark` (Java) açık
  fonksiyonların süresini ölçer ve istenirse başka bir sürümle karşılaştırır.
  Süre sınırı koymazlar, CI'da çalışmazlar.
- README'lere bütün fonksiyonların tablosu eklendi. Doğruluk iddiaları yeniden
  ölçüldü ve düzeltildi; test vektörlerinin dışındaki aralıklar eklendi.
- `npm run test:parity` yeni fonksiyonları, bozuk nokta nesnelerini ve binlik
  virgüllü metre metinlerini de iki dilde karşılaştırır. Bütün birim çiftleri ve
  Türkiye modülünün bütün kod çiftleri (alanın içinde ve dışında) her çalıştırmada
  denenir.
- Yeni sözleşme dosyaları: `grid-factors.csv`, `local-frame.csv`,
  `turkiye-tm.csv`, `turkiye-crs.csv`. Değerler GeographicLib 2.7 ve PROJ
  9.9.0'dandır ve 50 basamaklı aritmetikle denetlenir. `wgs84-proj.csv`, WGS 84
  UTM, UPS ve ECEF'i ikinci bir kaynakla, yalnız PROJ'la denetler.
- Geodezik sözleşme dosyalarının sınırı 1e-7 m'den 1,5e-8 m'ye indi ve basıklığı
  0,0099 olan 152 doğrudan satır eklendi.
- Sürüm iş akışı iki dilin karşılaştırmasını da çalıştırır. `SHA256SUMS` artık
  Maven'in `pom` dosyasını da içerir.
- Transverse Mercator serisi ve ECEF formülleri artık her dönel elipsoit için tek
  yerdedir. UTM, UPS ve ECEF sonuçları 1.2.0 ile bit düzeyinde aynıdır:
  sözleşme dosyalarının bütün noktaları ve JavaScript'te 4.000.000, Java'da
  2.100.000 rastgele çağrı karşılaştırıldı.
- Java'da `ThreadSafetyTest`: aynı çağrılar 16 iş parçacığında aynı anda yapılır,
  sonuç tek iş parçacığınınkiyle aynıdır.

## 1.2.0 — 2026-12-27

### Çıktısı veya kabulü değişenler

Beklenen değerlerini bu kütüphaneyle üreten dış test setleri yeniden
üretilmelidir. Önceki sürümün kabul edip artık reddedilen girdiler çoğunlukla
sessizce yanlış okunuyordu.

- **MGRS'ten okunan noktanın çıktıları.** `coordinateResults(fromMgrs(…))` /
  `Coordinates.results(Coordinates.fromMgrs(…))` MGRS ve UTM/UPS metnini
  karenin kendi ızgara değerinden yazar. Önceden merkez yeniden
  izdüşürülüyordu; 10 m'lik bir kare 1 m hassasiyetle yazıldığında 10 000
  karenin 6 641'inde (JavaScript) ve 6 613'ünde (Java) son hane 1 m
  düşüyordu. Merkezi komşu zona taşan kareler artık kodun zonunu korur. Aynı
  kural GeoConvert'indir. Bunun için `fromMgrs` sonucunda da `sourceGrid`
  bulunur (Java `CoordinateSource`'un beşinci bileşeni artık dolu): nesneyi
  bütünüyle karşılaştıran testler etkilenir. Merkezi 80°G–84°K dışına düşen
  karenin (`48XWU`) UTM/UPS metni, UTM orada bittiği için UPS'tir.
- **Açı metni.** İşareti olan sayı, sırasına değil işaretine göre okunur:
  `39°30"` artık 39°00'30" (önceden 39°30'), `39'` artık 0°39' (önceden
  39°). Tanınmayan karakter, yarım küre harfiyle birlikte eksi, tekrar eden
  veya ters sıralı birim ve birimi belirsiz `39°.5` `INVALID_ANGLE` verir.
  Önceden doğru okunan şu yazımlar da artık reddedilir: harf derece ile dakika
  arasında (`39N56`), S veya W ile artı (`+33 S`), sonda kalan iki nokta
  (`39:56:01:`), doğu anlamında `D` (`32°51'35" D`; `D` derece işaretidir).
  Yaygın tipografik işaretler (`”`, `´`, `−` …) artık kabul edilir.
- **Java'da boşluk.** Java ayrıştırıcıları JavaScript'le aynı kuralı kullanır:
  bölünmez boşluk ve öbür Unicode boşlukları kabul edilir (önceden hata),
  baştaki ve sondaki U+0000 gibi görünmez denetim karakterleri kabul edilmez
  (önceden atılırdı); sekme ve satır sonu yine atılır.
- **MGRS ve GEOREF'te eşit olmayan basamak grupları** reddedilir.
  `36S VK 88015 370` önceden boşluk atılıp ikiye bölünerek 53 km ötedeki kare
  olarak okunuyordu. Bölünmüş zon (`3 6SVK8800`) da reddedilir; `6SVK8800`
  kendi başına geçerlidir. Java `Mgrs.format` böyle kodun boşluklarını korur.
- **Metre alanlarında `500,000`** (`fromUtmUps`, ECEF, metre birimli CRS,
  `directGeodesic` ve `directTriaxialGeodesic` mesafesi, `cartesianToTriaxial`)
  `INVALID_NUMBER` verir; önceden 500 m okunuyordu.
- **JavaScript türleri.** `null`, `""`, `[]`, `true` ve benzerleri artık 0 veya
  1 sayılmaz. `utmUpsInverse` ve `encodeMgrsFromUtmUps` için `north`
  `boolean` olmalıdır; `"S"` metni önceden kuzey sayılıyordu.
  `decodeMgrs(kod, center)` `boolean` olmayan `center` değerini reddeder
  (`codes.map(decodeMgrs)` ilk kodu merkez yerine köşeye çözüyordu).
- **Birim dönüşümünde boşluk** yalnız üçlü gruplar arasında kabul edilir
  (`1 852 000`, `1.609 344`); `39 32` önceden 3932 okunuyordu.
- **Ekvator.** `fromUtmUps(36, "S", x, 10000000)` güney ızgarasında kalır
  (`36 M …`, `36S`); önceden kuzeye geçiyordu.
- **EPSG:3857.** İleri dönüşüm `a·asinh(tan φ)` ile hesaplanır: ekvatorda tam
  0 (önceden -7e-10 m), kenarlarda 34 nm'ye varan hata kalkar. Dünya kenarının
  yuvarlanmış yazımı (`20037508.34278925`) 1 µm pay ile kabul edilir. EPSG
  kodu baştaki sıfırlar olmadan döner.
- **Java metin yuvarlaması** (`CoordinateMath.fixed`) sayının tam ikili
  değerini yuvarlar; JavaScript ile aynı metni verir. `sincosd` 30° ve 45°
  katlarında tam değer üretir. `UnitConverter` hataları JavaScript ile aynı
  sırayla denetler. `CoordinateResult.resolution()` sabit sırayla dolaşılır.

- **Geodezik ters problem.** Ekvatora birkaç on nanometre uzaklıktaki, neredeyse
  karşılıklı noktalarda mesafe WGS 84'te 0,2 mm'ye kadar yanlıştı. Çözücü artık
  GeographicLib 2.8'in toleranslarını ve adım sınırını kullanır. Diğer noktalarda
  mesafe en çok 4 nm değişir; `iterations` farklı olabilir.
- **Java `Geodesic.direct` ve `samplePath`.** Tam kuzey/güney hattı başlangıç
  meridyeninde kalır; önceden boylam son basamakta kayıyor, zon sınırında UTM
  zonu, MGRS karesi ve D/B harfi değişebiliyordu.
- **Geodezik seçenekleri (JavaScript).** `options` düz nesne olmalı ve yalnız
  bilinen adları içermelidir; yanlış yazılan ad önceden yok sayılıyordu. Üç
  eksenli işlevler ve `utmUpsInverse` için de geçerlidir. Elipsoidin `a`, `f`, `b` değerleri `number`
  olmalıdır; `null` veya `""` artık küre anlamına gelmez.
- **Elipsoit (iki dil).** `b`, `a(1 − f)` değerinden 1,6e-7·a'dan (Dünya'da
  yaklaşık 1 m) fazla ayrılıyorsa `INVALID_ARGUMENT` verir.
- **Çoklu çizgi.** `measureGeodesicPolyline` tek noktayı ve seçenekleri de
  denetler; Java `measurePolyline` tek `null` noktalı listeyi reddeder.
- **Üç eksenli doğrudan problem.** İndirgenmiş uzunluğu `double` sınırını aşan
  hat `INPUT_LIMIT_EXCEEDED` verir; önceden dakikalarca hesaplayıp `NaN`
  dönebiliyordu.
- **Üç eksenli ters problem.** Karşılıklı ya da neredeyse karşılıklı noktalar
  saniyeler, bazen bir dakikadan uzun sürüyordu; şimdi ölçülen en uzun süre 2
  saniyenin altındadır. Karşı umbilikin yakınında `NO_CONVERGENCE` ya da daha
  uzun hat artık dönmez.
- **Üç eksenli ters problem, cut locus'un ucunda** (90° azimutlu hattın eşlenik
  noktasının birkaç metre yakını) 1.1.0'da bütünüyle yanlış bir hat (WGS84
  biçiminde 134 km uzun; 3, 3, 1 yarı eksenlerinde 3,14 yerine 15,03) ya da
  `NO_CONVERGENCE` dönebiliyordu: (0°, 0°) → (0,000000001°, 179,396494°). Artık
  en kısa hat bulunur.
- **Üç eksenli `ambiguous`** kısa hatlarda yanlışlıkla `true` olmaz, cut
  locus'un ucunda da iki eş hattı görür. 1e100'den büyük ve 1e-100'den küçük
  yarı eksenler doğru hesaplanır.
- **Uzun (prolate) elipsoitte `NaN`.** Boylamları 180° ayrı, enlemleri son
  basamak farkıyla karşılıklı noktalarda mesafe artık `NaN` değildir.
- **Ham `TypeError` yerine hata kodu.** Sayıları metne dönmüş `sourceGrid` ve
  `getUnit`'e verilen kategori adı `INVALID_ARGUMENT` verir. Yüksekliği
  taşan girdide JavaScript `ecefToGeodetic` `Infinity` yerine, Java'daki gibi
  `INVALID_NUMBER` verir.
- **80°G ve 84°K'deki noktanın UTM metni** milimetreye yuvarlanınca sınırı en çok
  0,5 mm aşıyor, `fromUtmUps` kütüphanenin kendi metnini reddediyordu; ters
  dönüşümün payı 1 mm'dir.

### Bilinen hata (1.1.0)

- Tam metrelik UTM/UPS girdisinin ve MGRS karesinin MGRS'e geri yazımında son
  hane 1 m eksik olabilir (yukarıdaki ve aşağıdaki düzeltmeler bu sürümdedir).

### Eklenenler

- **Bant harfli UTM.** `fromUtmBand(zone, band, easting, northing)` /
  `Coordinates.fromUtmBand`: haritadaki `36S 500000 4420370` yazımı. Bant
  yarım küreyi verir ve nokta o bantta değilse yeni `INVALID_BAND` kodu döner.
- `mgrsFinerThanSource` / `CoordinateResult.mgrsFinerThanSource()`: istenen
  MGRS hassasiyeti kaynak hücreden inceyse `true`.
- `contracts/angle-cases.csv`, `input-cases.csv`, `test-vectors/mgrs-cell.csv`
  ve genişletilen `error-cases.csv`: iki çekirdek aynı satırları okur.
- Vektör dosyalarının SHA-256 özeti ve satır sayısı iki dilde denetlenir;
  UTM/UPS, MGRS ve EPSG toleransı 1 µm yerine 10 nm'dir. Olası 192 772
  MGRS 100 km karesinin tamamı ve tam yarımda kalan DMS/DDM değerleri sınanır.
- GitHub sürümlerine `SHA256SUMS` dosyası eklenir; paket Node 20'de de denenir.
- Java `GeodesicPath`, JavaScript'teki gibi azimut ve alan belirsizliğini de
  taşır (kaydın sonuna iki bileşen eklendi).
- `npm run test:parity`: rastgele ve bozuk girdilerde iki çekirdeği
  karşılaştırır.
- **UTM/UPS'ten doğrudan MGRS.** JavaScript'te `encodeMgrsFromUtmUps(zone,
  north, easting, northing, precision = 5)`, Java'da
  `Mgrs.encode(GridCoordinate, int)`: enlem/boylama uğramadan, verilen doğu
  ve kuzey değerinin kendi haneleriyle kodlar. Zon verildiği gibi korunur ve
  UTM ters dönüşümünün 80°G–84°K sınırı yerine MGRS'in kendi sınırları
  uygulanır (GeographicLib 2.7 `MGRS::Forward(zone, northp, x, y, …)`).
- `fromUtmUps` / `Coordinates.fromUtmUps` girilen ızgara değerlerini kaynakta
  taşır: JavaScript'te `sourceGrid` alanı, Java'da
  `CoordinateSource.sourceGrid()` (kaydın yeni beşinci bileşeni; dört
  bileşenli kurucu korunur, yeni fabrika `CoordinateSource.gridPoint`).
- `contracts/test-vectors/mgrs-from-grid.csv`: GeoConvert 2.7'ye ızgara metni
  verilerek üretilen 3 600 satır (1 200 tam metre; 10 m–100 km hücrelerin tam
  katı olan 1 200 değer, hassasiyet 4–0; 1 200 milimetrelik değer). İki
  çekirdek de birebir metin eşitliğiyle geçer.

### Düzeltilenler

- **Tam metrelik UTM/UPS girdisinde MGRS son hanesi.**
  `coordinateResults(fromUtmUps(…))` /
  `Coordinates.results(Coordinates.fromUtmUps(…))` MGRS'i artık girilen doğu
  ve kuzey değerinden yazar. Önceden değer enlem/boylama çevrilip yeniden
  izdüşürülüyor, birkaç nanometre eksik dönen tam metre kırpılınca son hane
  1 m düşüyordu (UPS kuzey 1898801 D, 2612839 K → `Y YP 98801 12838`;
  doğrusu `…12839`). Tam metrelik girdilerin yaklaşık yarısında görülüyordu. Girilen
  değerler yalnız noktanın standart zonundaysa ve izdüşümle 1 µm içinde
  tutuyorsa kullanılır; aksi halde önceki davranış sürer. `utmUps` metni de
  girilen değeri yazar. `encodeMgrs(enlem, boylam)` değişmedi.

## 1.1.0 — 2026-12-04

### Eklenenler

- **WGS 84 geodetik ↔ ECEF.** JavaScript'te `geodeticToEcef(latitude,
  longitude, height = 0)` ve `ecefToGeodetic(x, y, z)`, Java'da
  `Geocentric.geodeticToEcef` ve `Geocentric.ecefToGeodetic`; Java sonuç
  tipleri `GeocentricCoordinate` ve `GeodeticCoordinate`. İleri dönüşüm EPSG
  Guidance Note 7-2 §2.2.1 kapalı formudur; ters dönüşüm GeographicLib 2.7
  `Geocentric::IntReverse` portudur (Vermeille 2011; merkez ve kutup
  dalları korunur, merkez kuzey kutbu ve h = −b döner).
- `contracts/test-vectors/ecef.csv`: CartConvert 2.7 ile üretilen 1 172 ileri
  ve 1 264 ters satır (kutuplar, ekvator, ±180°, 40 000 km'ye yükseklikler,
  −6 356 752 m derin noktalar, 7 000–40 000 km yarıçaplı uzak noktalar ve
  10 km altındaki merkez çevresi). Sınırlar ileri 1e-8 m/bileşen, ters
  1e-11° enlem/boylam ve 1e-8 m yükseklik; ölçülen en büyük fark 7,5 nm.
  Yardımcı `hypot` tüm double aralığında güvenlidir: çok küçük ve çok büyük
  girdilerde ölçeklenir, böylece 1e-200 gibi eksen bileşenleri sıfıra
  çökmez; uzaklığı 1e9 m’yi aşan vektör satırlarında yükseklik sınırı
  1e-15·|h| bağıl sınırdır.
- JavaScript ve Java testlerinde 10 000 tohumlu nokta ile
  `ecefToGeodetic(geodeticToEcef(p))` gidiş-dönüş testi; GIGS 5201 ve
  Guidance Note 7-2 §2.2.1 dış kontrolleri.
- Yeni hata sözleşmesi satırları: enlem/boylam/yükseklik aralığı ve sonlu
  olmayan sayı reddi (`LATITUDE_OUT_OF_RANGE`, `LONGITUDE_OUT_OF_RANGE`,
  `INVALID_NUMBER`); yeni hata kodu eklenmedi.
- NMEA 0183 konum metni: JavaScript `formatNmea(value, axis, minuteDigits = 4)`
  (`3956.0019N`, `03251.5845E`), `parseNmea(text, axis)` ve `fromNmea(lat, lon)`;
  Java `NmeaFormat.formatNmea` / `parse` / `parsePair` ve `Coordinates.fromNmea`.
  `formatNmea` 0–9 basamak kabul eder ve `formatDdm` ile aynı `encodeParts`
  yuvarlamasını kullanır; `parseNmea` enlemde tam iki, boylamda tam üç derece
  hanesi, doğru yarım küre harfi ve 60'ın altında dakika ister; işareti ve
  yanlış genişliği `INVALID_ANGLE` ile reddeder. Virgülle ayrılmış iki NMEA
  alanı (`3956.0019,N`) de kabul edilir. Mevcut biçimlerin çıktısı değişmedi.
- Sözleşme vektörleri: `contracts/test-vectors/nmea.csv` (5400 satır).
  Biçim satırları GeographicLib `DMS::Encode` dakika çıktısından (`:` kaldırılarak),
  çözümleme satırları tam tamsayı aritmetiğiyle hesaplanan
  `derece + dakika/60` değerinden üretilir; reddetme satırları
  `contracts/error-cases.csv` içindedir. JavaScript ve Java testleri her iki
  çekirdeği ve 10 000 tohumlu değer × 10 basamak için yarım son-hane
  yuvarlama özelliğini denetler.
- Dış doğrulama: gpsd projesinin gerçek alıcı günlükleri (`test/daemon`,
  BSD lisansı); GGA/RMC/GLL alanları `parseNmea` ile çözülüp gpsd TPV
  konumlarıyla karşılaştırılır ve `formatNmea` alan metnini geri üretir.

### Düzeltilenler

- **Negatif sıfır yarım küresi.** `formatDms`, `formatDdm`, `formatNmea`,
  `utmUpsForward` (dolayısıyla `encodeMgrs` ve `coordinateResults`) yarım
  küreyi artık değerin işaret bitinden seçer; `-0` güney/batıdır. GeographicLib
  2.7 aynı kuralı kullanır (`UTMUPS::Forward`: `northp = !signbit(lat)`;
  `MGRS::CheckCoords` güney ekvator northing'ini 2^-28 m aşağı kaydırır).
  Java'da `DmsFormat.hemisphere` ve `UtmUps.forward` aynı düzeltmeyi aldı;
  `Coordinates.fromNmea("0000S", "00000W")` artık `-0` döndürür ve S/W yazar.
  Sözleşme vektörlerine `-0` satırları eklendi: görüntü ve NMEA'da 0, 1, 2, 4
  basamak, UTM'de üç nokta, MGRS'te 0, 1, 2, 4 hassasiyet.

- **DMS metin çözümleme.** `parseAngle` / `DmsFormat.parse` artık
  GeographicLib 2.7 `DMS::InternalDecode` kuralını uygular: ondalık nokta
  yalnız son bileşende bulunabilir; ondalık noktası olmayan dakika ve saniye
  0–59 arasında tam sayı olmalıdır, ondalık noktası olan değer ise 0–60
  aralığındadır (tam 60 kabul edilir ve bir üst bileşene taşınır). Böylece
  `5d60.`, `5d60.0` ve `5d30'60.0"` kabul edilir; `5d60`, `5d30'60"`,
  `5.5d30` ve `5d30.5'10` reddedilir. NMEA çözümlemesi değişmedi.

- **Trailing S kuralı daraltıldı.** `parseAngle` / `DmsFormat.parse` içindeki
  "üç bileşenden sonra `S` belirsiz" kuralı artık yalnızca dakika birimi
  `m`/`M` ile yazıldığında uygulanır. `05:01:52S`, `05:01:52.5S` ve
  `39d56'00.114s` gibi GeographicLib çıktıları güney olarak kabul edilir;
  `39d56m00.114s` ve `39d56m00.114sN` reddedilmeye devam eder.

## 1.0.0 — 2026-11-19

İlk yayım. Paketler yeni adlarıyla GitHub Packages'ta yayımlanır: JavaScript `@omcoskun/convert-tools`, Java `io.github.omcoskun:convert-tools` (Java paketi `io.github.omcoskun.converttools`). Eski adlar (`@convert-tools/core`, `io.github.mertc0604:convert-tools-core`) hiç yayımlanmadı. Aşağıdakiler iç 3.0.0 etiketinden bu yana yapılan değişikliklerdir.

### Kırıcı değişiklikler

**UTM alanı**

- İleri UTM dönüşümü artık merkez meridyene 6° kuralı yerine zon ızgarasını
  kullanır: doğu 0…1 000 000 m veya kuzey 0…10 000 000 m aralığının dışına
  düşen nokta `OUTSIDE_UTM_DOMAIN` ile reddedilir (1e-6 m pay). Yüksek
  enlemlerde 6°'den uzak ama ızgarada kalan noktalar artık kabul edilir;
  ızgara dışına taşan noktalar artık ileri dönüşümde de reddedilir.
- Ters UTM dönüşümü 80°G–84°K dışındaki ızgara noktalarını
  `GRID_COORDINATE_OUT_OF_RANGE` ile reddeder (1e-9° pay). MGRS çözme bu
  denetimi atlar (`latitudeLimit: false`), çünkü 100 km kareler 84°K'nin
  ötesine uzanır.

**Geodezik çözücü**

- Ters ve doğrudan geodezik problemler artık Vincenty yerine Karney'nin
  algoritmasıyla (GeographicLib `Geodesic` / `GeodesicLine`, 6. derece seri)
  çözülür. Vincenty, "shooting" ve cut-locus kodu kaldırıldı; yedek çözücü
  yoktur.
- `inverseGeodesic` sonucunda `solver` artık `"karney-inverse"` (çakışık
  noktalarda `"identity"`), `algorithm` `"ellipsoidal"` olarak kalır.
  `directGeodesic` sonucunda `algorithm` `"karney-direct"` oldu.
- `iterations`: ters problemde Newton/bisection döngüsünün gerçekleştirdiği
  boylam değerlendirmesi sayısı (döngü sayacı + son değerlendirme); yalnız
  kimlik sonucunda ve kapalı form meridyonel/ekvatoral/kısa çizgi
  yollarında 0. Doğrudan problemde her zaman 0.
- `ambiguous` artık kesin kuralla belirlenir: `lat1 + lat2 == 0` tam olarak
  sağlanır ve (a) iki nokta kutupsa, (b) `|lon12|` tam olarak 180° ise veya
  (c) `f > 0` iken `|lon12|`, cut-locus sınırı
  `180 (1 − f A3(eps) cos(beta1))` değerini 1e-9°'den fazla aşıyorsa `true`.
  `f < 0` için yalnız (a) ve (b) geçerlidir. Yakın ama benzersiz antipodal
  rotalar artık `false` döndürür.
- `tolerance` ve `maxIterations` seçenekleri geriye dönük uyumluluk için
  kabul edilir (ters problemde eskisi gibi doğrulanır), ancak çözücü
  tarafından yok sayılır; kullanımdan kaldırılmıştır.
- `NO_CONVERGENCE` hata kodu sözleşmede kalır; geodezik fonksiyonlar artık bu
  kodu üretmez. Karney yöntemi iterasyon sınırına ulaşırsa son iterasyonu
  döndürür (GeographicLib ile aynı).
- Tam antipodlarda rota kuzey kutbu üzerinden alınır (ilk azimut 0°, son
  azimut 180°); `f < 0` iken kutup çifti dışında çözülen azimutlar döner.
  `f = 0` küre desteklenir.
- GeodTest (500.000 satır): en büyük ters mesafe hatası 1,1e-8 m, azimut
  kaynaklı uç kayması 7,5e-8 m, doğrudan konum hatası 1,0e-8 m; tam set
  2,3 s. Vincenty sürümünde bu değerler 7,58e-5 m, 5,68e-5 m ve 9,05e-5 m,
  süre 197 s idi.

### Eklenenler

- Ters geodezik sonuçları (iki nokta ve rota segmentleri) iki yeni alan
  taşır: `bearingUncertaintyDegrees` (Java `bearingUncertaintyDegrees()`),
  azimutların kesin değerden en fazla ne kadar uzak olabileceği,
  `max(1e-11°, 1e-7 m / |m12|)` (en çok 180°); ve
  `areaUncertaintySquareMetres`, S12 için `rad(azimut belirsizliği) ·
  min(2 c², s12² / 2) + 1e-14 c²`, yani azimut belirsizliği kadar ayrılan iki
  geodezik arasında kalan alan. Neredeyse antipodal noktalarda azimut ve S12 girdinin son
  bitlerine duyarlıdır; bu alanlar gösterilen basamakların anlamlı olup
  olmadığını söyler. Azimut tanımsızken ikisi de `null`'dır. GeodTest'in
  500 000 satırında (belirsiz rota satırları hariç) ikisi de tutar: en büyük
  `|Δazi|·|m12|` 1,27e-8 m; S12 hatası her blokta sınırın en çok 0,083'ü.

- Ters ve doğrudan geodezik sonuçları (JavaScript `inverseGeodesic`,
  `directGeodesic`, `sampleGeodesicPath`, `measurePolyline` segmentleri;
  Java `GeodesicResult`, `DirectResult`, `GeodesicPath`) beş yeni alan
  taşır: `arcDegrees` (a12), `reducedLengthMetres` (m12), `geodesicScale12`
  (M12), `geodesicScale21` (M21) ve `areaSquareMetres` (S12, geodezik ile
  ekvator arasındaki alan; GeographicLib tanımı, C4 alan serisi). Çakışık
  noktalarda ve sıfır mesafede 0, 0, 1, 1, 0. Tam antipodlarda beşi de
  döndürülen kuzey kutbu rotasını anlatır (a12 = 180°, S12 = c²π).
- Sözleşme vektörleri: `geodesic-wgs84.csv` ve `geodesic-direct.csv` yeni
  sütunlar aldı; küre, f = 1/150, f = 1/50 ve iki prolate elipsoit için
  `geodesic-ellipsoids.csv` ve `geodesic-direct-ellipsoids.csv` eklendi
  (GeodSolve `-f -p 9`).

- Üç eksenli elipsoitte geodezik (ayrı modül `src/geodesy/triaxial/`):
  `inverseTriaxialGeodesic`, `directTriaxialGeodesic`, `triaxialToCartesian`,
  `cartesianToTriaxial`; Java `TriaxialGeodesic`. Konumlar elipsoidal enlem β
  ve boylam ω (Karney 2025); m12, M12, M21 dahil. Yöntem ve kanıt:
  `docs/TRIAXIAL_VALIDATION.md`. Vektörler `triaxial-inverse.csv`,
  `triaxial-direct.csv` (Geod3Solve). Doğrulama araçları
  `validate-geod3test.mjs`, `Geod3TestFullSet`.
- Üç eksenli ters problem sonucu (`inverseTriaxialGeodesic` ve Java
  `InverseResult`, son bileşen) `ambiguous` alanını taşır: nokta çifti için
  aynı uzunlukta birden çok en kısa jeodezik varsa `true`, yoksa ve çakışık
  noktalarda `false`. Eş uzunluktaki jeodeziklerin seçimi ile umbilik
  noktalardaki azimut etiketi artık GeographicLib (`Geod3Solve` 2.7) ile
  aynıdır; kurallar `docs/TRIAXIAL_VALIDATION.md` içindedir. Sözleşme
  vektörleri: `triaxial-conventions.csv` (212 satır, `ambiguous` sütunu).

### Düzeltilenler

- `formatDms` / `formatDdm` (Java `DmsFormat.formatDms` / `formatDdm`)
  son haneyi GeographicLib `DMS::Encode` gibi yuvarlar: önce tam dereceyi
  ayırır, kalanı saniyeye veya dakikaya çevirip ikili değerden tam ondalık
  yuvarlar (tam eşitlikte çifte). Önceden açının tamamı 3600 (ya da 60) ve
  10^basamak ile çarpılıp yuvarlanıyordu; yarım birime çok yakın değerlerde
  ve 9 basamakta son hane bir birim kayabiliyordu (ör. 89,500138888888884°
  0 basamakta `89°30'01"N`, doğrusu `89°30'00"N`). Yeni
  `display-formats.csv` (5400 satır, her basamak sayısı 0–9) bunu iki dilde
  denetler.

- JavaScript ters çözücü iki noktada GeographicLib C++ 2.7'den ayrılıyordu
  (Newton bracket güncellemesi `numit > maxit1` ve prolate InverseStart'ta
  `lam12x`). Ekvatora çok yakın prolate çizgilerde mesafe 9,5 cm'ye kadar
  sapıyordu (f = −1/50); artık 4e-9 m. Java zaten C++ ile aynıydı.
- Java `Geodesic.direct` azimutu motora `((x % 360) + 360) % 360` ile
  yuvarlanmış olarak veriyordu (1 ulp kayıp); artık JavaScript gibi ham
  değeri verir, motor kesin `AngNormalize` uygular.
- Üç eksenli ters problem kaustik yakınındaki (m12 ≈ 0) bazı çiftlerde en
  kısa jeodeziği kaçırıp daha uzun bir hat döndürüyordu (bulunan CAYLEY
  çiftinde 0,6 b): kaçırma mesafesinin yerel en küçüğü doğru hattan birkaç
  ışın uzakta kalabiliyordu. Komşu iki ışın arasında P2'nin hattın bir
  yanından öbür yanına geçtiği yerler artık Newton'a başlangıç verir.
- Üç eksenli ters problemde `ambiguous`, kısa ya da eşleniğe yakın hatlarda
  yanlışlıkla `true` olabiliyordu: aynı hatta yakınsayan iki Newton
  çözümünün azimutları 1e-8° düzeyinde ayrılıyordu. Farklı jeodezik sayılmak
  için gereken azimut farkı 1e-9°'den 1e-6°'ye çıktı.
- Üç eksenli ters problem, 1. noktanın cut locus'unda (β2 = −β1) eşlenik
  noktaya yakın çiftlerde iki eş uzunluktaki en kısa jeodezikten birini
  bulup öbürünü kaçırıyordu ve `ambiguous` `false` dönüyordu: iki en kısa hat
  ile aralarındaki biraz daha uzun üçüncü hat 0,5°'den dar bir aralığa
  sığıyordu (Geod3Test hold-out koşusunda 500 000 satırın 2'si). Birbirinden
  iki kaba ışın aralığından az uzak her iki farklı çözüm artık birbirine göre
  yansıyan azimutta Newton'a başlangıç verir. Vektörler:
  `triaxial-cut-locus.csv` (32 satır, iki çiftin simetrik biçimleri).
- Üç eksenli ters problemde eş uzunluktaki jeodezikler arasındaki seçim
  artık yuvarlamaya bağlı değil: uzunlukları 1e-13 içinde eş olan farklı
  hatlardan cos(α1)'i büyük olan, cos(α1) eşitse sin(α1)'i büyük olan döner
  (umbilik uçlarda değişiklik yok; β = 0 elipsi kuralı R1 bundan sonra
  uygulanır). Önceden JavaScript ve Java Geod3Test'in 120 satırında farklı,
  ikisi de geçerli hatlar döndürüyordu.

### Değişenler

- Üç eksenli ters problem hızlandı (CAYLEY'de 1000 rastgele çiftte ortanca
  4,1 ms; diğer elipsoitlerde 10–60 kat): azimut yelpazesi ve Newton'un ilk
  aşaması sabit adımlı Runge–Kutta ile izlenir, son aşama değişmeden
  Gragg–Bulirsch–Stoer ile. Yedi elipsoitte eski sonuçlarla fark en çok
  1,6e-14 b.
- Hold-out açıldı (`contracts/test-vectors/holdout.txt` `enabled`):
  `geodtest-sample.csv` ve `geod3test-sample.csv` her push'ta iki dilde
  denetlenir, ters sonuçların raporladığı belirsizlik dahil. Tam GeodTest ve
  Geod3Test setleri için elle tetiklenen `full-validation.yml` iş akışı
  eklendi (Zenodo'dan MD5'li indirme, sabit SHA-256'lı GeographicLib 2.7
  referansı, iki dil). `validate-geodtest.mjs` ve `GeodTestFullSet` yeni
  `uncertaintyRatio` ölçüsüyle raporlanan belirsizliği her satırda denetler
  (sınır 1).

## Yayım öncesi geçmiş

Aşağıdaki girdiler eski `@convert-tools/core` ve `io.github.mertc0604:convert-tools-core` adlarına aittir. Bu numaralarla hiçbir yayım yapılmadı; yalnızca repo içinde kullanıldılar.

### 3.0.0 (iç etiket) — 2026-11-13

Doğruluk kriteri artık `contracts/` altındaki dilden bağımsız dosyalardır:
GeographicLib 2.7'den üretilen vektörler, `error-codes.json` ve
`error-cases.csv`. İki çekirdek de bu dosyaların tamamını geçer. Doğrulama
sonuçları: `docs/UTM_MGRS_VALIDATION.md`.

#### Kırıcı değişiklikler

**Hatalar**

- Tüm hatalar tek tiptir: JS'te `ConvertToolsError` (`Error` alt sınıfı,
  `code` alanı), Java'da `ConvertToolsException`
  (`IllegalArgumentException` alt sınıfı, `code()` metodu). Kod listesi
  `contracts/error-codes.json`'dadır ve iki dilde aynıdır.
- Java: sıfıra bölme artık `ArithmeticException` değil, geodezik yakınsamama
  artık `IllegalStateException` değil; ikisi de `ConvertToolsException`
  (`DIVISION_BY_ZERO`, `NO_CONVERGENCE`).
- JS: `formatDms` / `formatDdm` sonlu olmayan, enlem/boylam aralığı dışındaki
  değerleri ve 0–9 dışındaki basamak sayısını reddeder (önceden metin
  üretiyordu). Java zaten reddediyordu.

**UTM / UPS**

- Transverse Mercator, Karney (2011) 6. derece Krüger serisine geçti. İleri
  ve ters dönüşüm GeoConvert ile 5 nm içinde aynıdır. Önceki sürüme göre
  sonuçlar zon kenarında 11,5 mm'ye, merkez meridyenden çok uzak ters
  dönüşümde metrelere kadar değişebilir (önceki sonuçlar yanlıştı).
- Boylam +180° standart zonda zon 1'dir (önceden 60).
- EPSG:327xx'te ekvator (enlem 0) artık 10 000 000 m northing ile yazılır
  (önceden 0).
- UPS ters dönüşümü artık yalnız 60° enlem çemberi içindeki grid
  koordinatlarını kabul eder (+1 µm pay). Önceki kabul alanı
  700 000–3 300 000 m karesiydi; karenin köşeleri 60°'nin dışındaydı.
  Dışarıdaki noktalar `GRID_COORDINATE_OUT_OF_RANGE` ile reddedilir.
- Java: `Wgs84.meridionalArc` kaldırıldı (yalnız eski UTM serisi
  kullanıyordu).

**MGRS**

- Zon her zaman iki haneyle yazılır: `01HEU` (önceden `1HEU`). Tek haneli
  girdi hâlâ çözülür.
- Basamaklar GeographicLib gibi önce mikrometreye taban alınıp sonra kesilir.
- Çözme, 100 km karenin harf bandına düşüp düşemeyeceğini GeographicLib
  `UTMRow` kuralıyla denetler. Önceden kabul edilen bazı kodlar (ör.
  `32NQQ7070975688`, `26PJD`, `54JSV20`) artık `MGRS_SQUARE_NOT_IN_BAND`
  ile reddedilir. Hata mesajları değişti.

**GARS / GEOREF**

- GARS: boylam +180° artık bant `001`'e düşer (önceden `720`).
- GEOREF: kodlayıcı dakika değerine `1e-10` ekleyerek kesiyordu; dakika
  çizgisinin ~0,1 mm altındaki nokta bir sonraki hücreye yazılıyordu.
  Artık GeographicLib'in tamsayı algoritması kullanılır.

**Paket (JS)**

- TypeScript bildirim dosyaları (`*.d.ts`) ve `exports` içindeki `types`
  koşulları kaldırıldı; tipler JSDoc ile belgelenir.

#### Eklenenler

- JS: CommonJS desteği. `exports` içinde `import` → `src/` (ESM),
  `require` → `dist/cjs/` (Babel yalnız modül dönüşümü yapar; BigInt ve
  diğer sözdizimi aşağı çevrilmez).
- JS: `ConvertToolsError`, `ERROR_CODES` tüm giriş noktalarından dışa
  aktarılır.
- Java: `ConvertToolsException`, `ErrorCode`, `UtmUps.latitudeBandIndex`,
  `UtmUps.utmForward(lat, lon, zone, north)`.

#### Sözleşme dosyaları

- `contracts/test-vectors/` kodun kendi çıktısından değil, GeographicLib 2.7
  ve bağımsız bir EPSG:3857 formülünden üretilir
  (`contracts/tools/generate-vectors.mjs`, `manifest.json` SHA-256 ve araç
  sürümlerini kaydeder). UTM satırları `coordinate-projections.csv`'den
  `utm-ups-forward.csv` / `utm-ups-inverse.csv`'ye taşındı; yeni dosyalar:
  `mgrs-forward.csv`, `mgrs-reverse.csv`, `gars.csv`, `georef.csv`,
  `geodesic-direct.csv`.
- Yeni: `contracts/error-codes.json`, `contracts/error-cases.csv`.
