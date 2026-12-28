# Convert Tools — Java

Java 17 için dış bağımlılığı olmayan kesin uzunluk ve açı dönüşümü, koordinat
formatları, CRS dönüşümü, yerel çerçeve (ENU, NED) ve WGS 84 geodezi
çekirdeğidir. JavaScript
çekirdeğiyle aynı birim kimliklerini, metre/derece sözleşmesini ve
`contracts/test-vectors` referanslarını kullanır. Bu belgede adı geçen `docs/`
ve `contracts/` dosyaları [depodadır](https://github.com/omcoskun/convert-tools),
jar'da yoktur.

## Kurulum

Paket GitHub Packages'ta yayımlanır. Kurmak için `read:packages` yetkili bir
classic kişisel erişim token'ı (PAT) gerekir; repo gizli yapıldıktan sonra
repoya erişim de gerekir. Java paketinin adı ve jar'ın modül adı
(`Automatic-Module-Name`) `io.github.omcoskun.converttools`'tur.

**Maven.** `~/.m2/settings.xml` içinde `github` kimlikli bir sunucu tanımlayın
(kullanıcı adı ve PAT), projeye repository'yi ve bağımlılığı ekleyin:

```xml
<!-- ~/.m2/settings.xml -->
<servers>
  <server>
    <id>github</id>
    <username>GITHUB_KULLANICI_ADI</username>
    <password>TOKEN</password>
  </server>
</servers>

<!-- pom.xml -->
<repositories>
  <repository>
    <id>github</id>
    <url>https://maven.pkg.github.com/omcoskun/convert-tools</url>
  </repository>
</repositories>
<dependencies>
  <dependency>
    <groupId>io.github.omcoskun</groupId>
    <artifactId>convert-tools</artifactId>
    <version>1.2.0</version>
  </dependency>
</dependencies>
```

**GitHub erişimi olmadan.** Her sürümün GitHub Release'ında
`omcoskun-convert-tools-<sürüm>.tgz` ve `convert-tools-<sürüm>.jar` dosyaları
vardır. Tarball `npm install ./omcoskun-convert-tools-1.2.0.tgz` ile kurulur;
jar classpath'e eklenir. İkisi de hesap ve ağ gerektirmez.

**Sürüm.** Bu belge 1.2.0'dan sonraki kodu anlatır. 1.2.0'da şunlar yoktur:
`Coordinates.fromUtmText`, `CrsPoint`, `CrsTransformer`'ın `describe`, `isSupported` ve
`SUPPORTED_CRS_CODES` üyeleri, `UtmUps.gridFactors`, `LocalFrame`, `TurkiyeCrs`,
açı birimleri, `us-survey-foot`, `fathom`, `data-mile`, modül adı ve `Mgrs`,
`UtmUps`, `Geocentric` sınıflarının nokta alan şu yöntemleri:
`encode(CoordinateSource, int)`, `forward(CoordinatePoint)`, `geodeticToEcef(CoordinatePoint)`,
`geodeticToEcef(GeodeticCoordinate)` ve `Geocentric`'in `Ellipsoid` alan iki yöntemi.
1.2.0'da `fromUtmUps` yalnız `N` ve `S` alır ve iki anlama uyan `S`'yi hata vermeden
güney okur; `utmUps()` güneyi `21S` diye yazar.

Bütün sınıfların listesi [sondadır](#bütün-sınıflar).

## Kesin uzunluk dönüşümü

```java
UnitConversion result = LengthConverter.convert(
    "1",
    "nautical-mile",
    "metre",
    24
);

System.out.println(result.value()); // 1852
```

Ondalık gösterimi sonsuz süren bir sonuç yeniden dönüştürülecekse gösterilen
metin yerine kesin değer taşınır:

```java
UnitConversion first = LengthConverter.convert(
    "1", "metre", "nautical-mile", 24
);
UnitConversion back = LengthConverter.convert(
    first.exactValue(), "nautical-mile", "metre", 24
);

System.out.println(back.value()); // 1
```

Açı ayrı bir kategoridir; `UnitConverter` kategori kimliğini de alır:

```java
UnitConversion mils = UnitConverter.convert("45", "angle", "degree", "nato-mil", 24);
System.out.println(mils.value()); // 800
```

| Kategori | Birimler |
|---|---|
| `length` | `millimetre`, `centimetre`, `metre`, `kilometre`, `inch`, `foot`, `yard`, `mile`, `nautical-mile`, `us-survey-foot` (1200/3937 m), `fathom` (kulaç, 1,8288 m), `data-mile` (1828,8 m) |
| `angle` | `degree`, `arcminute`, `arcsecond`, `nato-mil` (tam tur 6400), `gon` (tam tur 400), `turn` |

Her oran tam kesirdir. Radyan bu yüzden yoktur: derece karşılığı irrasyoneldir.
Açıda `exactMetres()` `null` döner. `UnitDefinition.metresPerUnit()` açıda
birimin derece karşılığını verir; adı uzunluktan kalmadır.

## Koordinat formatları

```java
CoordinateSource source = Coordinates.fromDms(
    "39°56'00.114\"N",
    "032°51'35.0712\"E"
);
CoordinateResult result = Coordinates.results(source, 5);

System.out.println(result.mgrs());
System.out.println(result.utmUps());
System.out.println(result.resolution().get(CoordinateFormat.MGRS));
```

Girdi için `fromDecimalDegrees`, `fromDms`, `fromDdm`, `fromNmea`, `fromMgrs`,
`fromUtmUps`, `fromUtmBand`, `fromUtmText`, `fromGars` ve `fromGeoref` kullanılabilir. MGRS, GARS ve GEOREF
bir nokta yerine hücre tanımlar; çözümleme hücre merkezini ve hücre
çözünürlüğünü birlikte döndürür.

`fromUtmUps` girilen doğu ve kuzey değerini kaynakta taşır (`sourceGrid()`);
`results` MGRS ve UTM/UPS metnini bu değerden yazar, böylece tam metre
girdinin haneleri korunur. Izgara değerinden doğrudan MGRS için:
`Mgrs.encode(new GridCoordinate(35, true, 491359, 3990835), 5)` →
`35SMV9135990835` (zon 0 = UPS).

**Adlı nokta.** `Mgrs.encode(enlem, boylam, …)` önce enlemi,
`Gars.encode(boylam, enlem)` ve `Georef.encode(boylam, enlem, …)` önce boylamı
alır. Sırayı düşünmemek için tek bir nesne verin:

```java
CoordinatePoint point = new CoordinatePoint(39.933365, 32.859742);

Mgrs.encode(point, 5);            // 36SVK8801520370
Gars.encode(point);               // 426LV22
Georef.encode(point, 4);          // QJCK51585600
UtmUps.forward(point);            // zon 36, 488015.987… D, 4420370.843… K
Geocentric.geodeticToEcef(point); // yükseklik 0
Geocentric.geodeticToEcef(new GeodeticCoordinate(39.933365, 32.859742, 938.25));

// from… sonucunda noktayı değil kaynağın kendisini verin; girilen metre korunur:
CoordinateSource grid = Coordinates.fromUtmUps("36", "N", "500000", "4420370");
Mgrs.encode(grid, 5);             // 36SWK0000020370
Mgrs.encode(grid.point(), 5);     // 36SWK0000020369
```

NMEA 0183 konum alanları `NmeaFormat.formatNmea` / `parse` ile de doğrudan
kullanılabilir: `NmeaFormat.formatNmea(39.933365, CoordinateAxis.LATITUDE)` →
`"3956.0019N"`, `NmeaFormat.parse("3956.0019N", CoordinateAxis.LATITUDE)` →
`39.933365`. `Coordinates.fromNmea` iki alanı birlikte çözer; enlemde iki,
boylamda üç derece hanesi ve doğru yarım küre harfi zorunludur.

Üç bileşenli güney DMS yazımında dakika birimi `m`/`M` ile yazılıyorsa `S`
öncesinde `"` veya `″` saniye işareti zorunludur. Belirsiz `39d56m00.114s`
girdisi sessiz yön değişimi yerine reddedilir. `05:01:52S` ve `39d56'00s`
gibi m'siz yazımlarda son `S`/`s` güney yarım küresidir.

Koordinat sonucunu harita mesafesi motoruna açıkça aktarmak için adaptör
kullanılır:

```java
CoordinateSource first = Coordinates.fromMgrs("36SVK8801520370");
CoordinateSource second = Coordinates.fromMgrs("38SLC3918701405");
GeodesicResult distance = Geodesic.inverse(
    Coordinates.toGeoPoint(first),
    Coordinates.toGeoPoint(second)
);
```

Hücre tabanlı kaynaklarda ölçüm, format sözleşmesi gereği hücre merkezleri
arasında yapılır.

## Girdi kuralları

Yanlış okunan bir girdi, hesap hatasından çok daha büyük sapma üretir. Bu
yüzden belirsiz metin ve yanlış tür tahmin edilmez, hata koduyla reddedilir.
İki dil aynı metni aynı biçimde okur; kuralların tamamı satır satır
`contracts/angle-cases.csv`, `input-cases.csv` ve `error-cases.csv`
dosyalarındadır.

- **UTM'de S harfi.** `S` hem güney hem 32°–40° kuzeydeki enlem bandıdır.
  Haritadaki `36S 500000 4420370` yazımında banttır ve `fromUtmBand` ile okunur;
  nokta verilen bantta değilse (yaklaşık 1 m pay ile) `INVALID_BAND` verir.
  `fromUtmUps` yarım küre alır: `"north"` veya `"south"`. Kısaca `N` ve `S` de
  yazılabilir, ama sayılar S bandına da uyuyorsa tek `S` tahmin edilmez,
  `AMBIGUOUS_HEMISPHERE` verir. `utmUps` metni güneyi bu yüzden `21south` diye yazar.
- **Tek parça UTM metni.** `fromUtmText` zonu, yarım küreyi, doğu ve kuzey değerini bu
  sırayla tek metinden okur: `36N 304024 4085894`, `21south 400357 4257699`,
  `UPS N 2000000 1500000`. Metrelerin ikisi de etiketli olabilir (`304024 E  4085894 N`
  veya `304024mE 4085894mN`). Tek anlamlı bant harfi de okunur (`35T 666000 4540000`);
  `S` iki anlama uyuyorsa `AMBIGUOUS_HEMISPHERE` verir. Harf yoksa, zon sondaysa,
  sayılar boşlukla bölünmüşse (`304 024`), virgül sayının önündeyse (`304024 ,4085894`)
  veya etiketsiz doğu değeri 1000 m'nin altındaysa (binlik noktayla yazılmış `304.024`)
  `INVALID_UTM` verir. Geçersiz zon, harf veya sayı, `fromUtmUps` ve `fromUtmBand` ile
  aynı kodu verir.
- **Virgül.** Ondalık ayırıcı olarak kabul edilir (`39,93`). Metre alanlarında
  `500,000` biçimi (üçlü gruplar) reddedilir: hem 500 m hem 500 km
  okunabilir. `500000,123` ve `0,123` kabul edilir. **Nokta her zaman ondalık
  ayırıcıdır:** `500.000` beş yüz metredir. Birim dönüşümünde virgül de her
  zaman ondalıktır: `1,852` = 1.852.
- **Boşluk.** Baştaki ve sondaki boşluk (kopyalanan belgelerdeki bölünmez
  boşluk dahil) atılır. Sayının içinde yalnız birim dönüşümünde ve yalnız
  üçlü gruplar arasında kabul edilir (`1 852 000`, `1.609 344`).
- **Açılar.** Sayının birimini işareti belirler: `39°30"` 39 derece 30
  saniyedir, `39'` 39 dakikadır. İşaretsiz sayılar sırayla derece, dakika,
  saniyedir. Birimler büyükten küçüğe ve birer kez yazılır; ondalık kısım
  yalnız son sayıda olabilir. İşaret ile yarım küre harfi bir arada
  reddedilir (`-39S`), `+` ile `N`/`E` dışında. `39°.5` ve `39 .5`
  reddedilir: 39,5° ya da 39° 0,5' okunabilir. Belge düzenleyicilerin koyduğu
  `’ ” ´ −` gibi işaretler kabul edilir.
- **Kare kodları.** MGRS ve GEOREF basamakları boşlukla ayrılmışsa iki eşit
  grup olmalıdır. `36S VK 88015 370` reddedilir; birleştirilseydi 53 km
  ötedeki kareyi gösterirdi. Doğrusu `36S VK 88015 00370`.
  Zon numarası da bölünemez (`3 6SVK8800`).
- **null.** Metin ve nesne parametrelerinde `null` hata kodu değil
  `NullPointerException` verir. İstisna: birim kimliği `null` ise
  `UNKNOWN_UNIT`, kategori `null` ise `UNKNOWN_UNIT_CATEGORY`; `CrsPoint`
  kurucusunda kod `null` ise `INVALID_ARGUMENT`, `transform(nokta, null)` ve
  `describe(null)` için `UNSUPPORTED_CRS`; `isSupported(null)` ise `false`
  döndürür.

MGRS'ten okunan nokta karenin ızgara koordinatlarını ve zonunu taşır
(`sourceGrid()`), bu yüzden `Coordinates.results` aynı haneleri geri yazar.
Kaynaktan daha ince hassasiyet istenirse ek haneler kare merkezinindir ve
`mgrsFinerThanSource()` `true` döner. Bant harfi kare merkezinin enlemine göre
yazılır (GeoConvert gibi): `36SVK88` → `36TVK88`, aynı kare. Merkezi
80°G–84°K dışına düşen iri karenin (`48XWU`) `utmUps` metni UPS'tir.

## CRS / EPSG dönüşümü

```java
CrsTransformation projected = CrsTransformer.transform(
    "EPSG:4326",
    "EPSG:32636",
    "32.859742",
    "39.933365"
);

CrsTransformation restored = CrsTransformer.transform(
    projected.target(),
    projected.source(),
    projected.x(),
    projected.y()
);
```

Desteklenen sistemler EPSG:4326, EPSG:3857, WGS 84 UTM kuzey/güney zonları ve
WGS 84 UPS kuzey/güneydir. API sırası her zaman X/Y'dir; EPSG:4326 için X
boylam, Y enlemdir. UTM alanı ızgarayla tanımlıdır: ileri dönüşüm zon
ızgarasının (0…1 000 000 m doğu, 0…10 000 000 m kuzey) dışına düşen noktayı,
ters dönüşüm 80°G–84°K dışındaki ızgara noktasını reddeder. MGRS çözmede
enlem denetimi yapılmaz.

### Adlı koordinatlar ve üç boyut

`CrsPoint` koordinatları adlarıyla okunur, ama sırayla kurulur. `geographic` ve
`geographic3D` önce enlemi, sonra boylamı alır. `projected` her kodda önce doğuyu
(`easting`, sağa değer), sonra kuzeyi (`northing`, yukarı değer) alır; EPSG'nin
önce kuzeyi yazdığı TM ve 3° dilim kodlarında da böyledir. Yer değiştirmiş iki
değer aralık içindeyse fark edilmez: enlem ile boylamda, EPSG:3857'de ve UPS'te
(5041, 5042) hata çıkmaz. EPSG:4979 ve EPSG:4978 yalnız bu yolla dönüştürülür:

```java
CrsPoint raised = CrsPoint.geographic3D("EPSG:4979", 39.933365, 32.859742, 938.25);
CrsPoint ecef = CrsTransformer.transform(raised, "EPSG:4978");
CrsPoint utm = CrsTransformer.transform(ecef, "EPSG:32636");

System.out.println(ecef.x());       // 4114477.257…
System.out.println(utm.easting());  // 488015.987…
System.out.println(utm.northing()); // 4420370.843…
```

| Tür (`CrsKind`) | Kodlar | Kurucu | Alanlar |
|---|---|---|---|
| `GEOGRAPHIC` | 4326 | `CrsPoint.geographic` | `latitude`, `longitude` |
| `GEOGRAPHIC_3D` | 4979 | `CrsPoint.geographic3D` | `latitude`, `longitude`, `height` (elipsoit yüksekliği) |
| `GEOCENTRIC` | 4978 (ECEF) | `CrsPoint.geocentric` | `x`, `y`, `z` |
| `PROJECTED` | 3857, 326xx, 327xx, 5041, 5042 | `CrsPoint.projected` | `easting`, `northing` |

- Koda uymayan kurucu ve noktada bulunmayan alan (`utm.latitude()`)
  `INVALID_ARGUMENT` verir.
- Üç boyuttan iki boyuta geçerken yükseklik atılır. Nokta elipsoidin 100 km'den
  fazla altındaysa `OUTSIDE_CRS_DOMAIN` verir: kilometre yazılmış ECEF değerleri
  ve konumu olmayan alıcının `0, 0, 0`'ı böyledir. İki boyuttan üç boyuta geçiş
  reddedilir, çünkü noktanın yüksekliği yoktur; 0 demek istiyorsanız noktayı
  EPSG:4979 ile ve yükseklik 0 vererek kurun.
- Kurucu yalnız kodu ve sayıların sonlu olduğunu denetler; noktanın sistemin
  sınırları içinde olup olmadığına dönüşüm bakar.

Desteklenen sistemlerin listesi ve EPSG'deki (v13.102) bilgileri:

```java
CrsTransformer.SUPPORTED_CRS_CODES.size();  // 126
CrsTransformer.isSupported("EPSG:4230");    // false
CrsDefinition definition = CrsTransformer.describe("EPSG:32636");
definition.name();       // WGS 84 / UTM zone 36N
definition.axes();       // [easting, northing]
definition.areaOfUse();  // AreaOfUse[west=30.0, south=0.0, east=36.0, north=84.0]
```

`areaOfUse()` EPSG'nin önerdiği alandır; dönüşümler kendi sınırlarını uygular.

### Türkiye: TUREF ve ED50

`coordinates.turkiye.TurkiyeCrs` ayrı bir sınıftır; bu kodları `CrsTransformer`
kabul etmez. Noktalar yine `CrsPoint`'tir:

```java
TurkiyeTransformation result = TurkiyeCrs.transform(
    CrsPoint.geographic("EPSG:4326", 39.933365, 32.859742), "EPSG:5255");

System.out.println(result.point().northing()); // 4422139.699…
System.out.println(result.point().easting());  // 488011.192…
System.out.println(result.operation());        // EPSG:5261
System.out.println(result.accuracyMetres());   // 1.0

TurkiyeCrs.CODES.size();                 // 39
TurkiyeCrs.describe("EPSG:5255").name(); // TUREF / TM33
```

| Datum | Kodlar |
|---|---|
| TUREF | 5250 (x, y, z), 5251 (yükseklikli), 5252, 5253–5259 (TM27–TM45), 5269–5275 (3° dilim 9–15) |
| ED50 | 4230, 2319–2325 (TM27–TM45), 2206–2212 (3° dilim 9–15), 23035–23038 (UTM) |
| WGS 84 | 4326, 4979, 4978 |

- **TUREF ile WGS 84 eşit sayılır** (EPSG:5261). Bu kabulün doğruluğu 1 m'dir;
  sonuçta `operation()` ve `accuracyMetres()` olarak yazar. Aynı datum içinde
  bunlar `null` ve 0'dır. İkisi yalnız o çağrıyı anlatır: art arda dönüşümlerde
  en büyük `accuracyMetres()` değerini kendiniz saklayın.
- **ED50 başka datuma çevrilmez**, `UNSUPPORTED_CRS` verir. Nedeni ve öbür
  desteklenmeyenler: [CRS desteği](../../docs/CRS_SUPPORT.md).
- Nokta 34,2–43,45° K ve 25,62–44,83° D arasında olmalıdır; değilse
  `OUTSIDE_CRS_DOMAIN`.
- 3° dilimlerin sağa değeri dilim numarasıyla başlar (`11488011`: dilim 11).
  Başka numara ve dilimin orta boylamından 500 km'den uzak nokta
  `OUTSIDE_CRS_DOMAIN` verir. TM kodlarında (5253–5259, 2319–2325) numara yoktur;
  yanlış kod fark edilmez
  ([örnekler](../../docs/KNOWN_LIMITATIONS.md#kütüphanenin-fark-edemediği-girdi-hataları)).

## Yakınsama ve ölçek

Harita (grid) kuzeyi ile gerçek kuzey arasındaki açı ve haritadaki uzunluğun
gerçek uzunluğa oranı:

```java
GridFactors factors = UtmUps.gridFactors(new CoordinatePoint(39.933365, 32.859742));
System.out.println(factors.zone());               // 36
System.out.println(factors.convergenceDegrees()); // -0.09003…
System.out.println(factors.scale());              // 0.999601…
```

- **Grid açısı = gerçek açı − yakınsama.** Grid kuzeyi gerçek kuzeyin
  doğusundaysa yakınsama artıdır, batısındaysa eksidir.
- Yalnız WGS 84 UTM ve UPS içindir. TUREF ve ED50 gridlerinin yakınsamasını ve
  ölçeğini kütüphane vermez: 39,9° K, 31° D noktasında yakınsama UTM'de −1,28°,
  TM30'da +0,64°'dir. Manyetik sapma da yoktur.
- İkinci parametre başka bir zonu seçer; `0` UPS'tir. Nokta o zonun gridine
  düşmüyorsa `OUTSIDE_UTM_DOMAIN` veya `OUTSIDE_UPS_DOMAIN` verir.
- Kutupta yön, noktanın yazıldığı boylama bağlıdır.
- Uzunluk elipsoit yüzeyindedir. Yükseklik düzeltmesi yapılmaz.

## Geodetik / ECEF

WGS 84 geodetik koordinatları ile Earth-Centred Earth-Fixed (ECEF) kartezyen
koordinatları arasında dönüşüm:

```java
GeocentricCoordinate ecef = Geocentric.geodeticToEcef(
    39.933365, 32.859742, 0
);
GeodeticCoordinate restored = Geocentric.ecefToGeodetic(
    ecef.x(), ecef.y(), ecef.z()
);
```

`Geocentric.geodeticToEcef` yükseklik verilmezse 0 kullanır; `String`
aşırı yüklemeleri `Coordinates` ile aynı ondalık metin kurallarını uygular.
Sonuç tipleri `GeocentricCoordinate` (x, y, z metre) ve
`GeodeticCoordinate` (enlem, boylam derece; yükseklik metre) değişmez
record'larıdır. Enlem ±90°, boylam ±180° dışında
`LATITUDE_OUT_OF_RANGE` / `LONGITUDE_OUT_OF_RANGE`, sonlu olmayan sayı
`INVALID_NUMBER` verir. Ters dönüşüm |yükseklik| en küçük çözümü döndürür;
merkez kuzey kutbu ve h = −b olur (GeographicLib ile aynı).

### Yerel çerçeve: ENU ve NED

`LocalFrame` bir başlangıç noktasına göre doğu, kuzey, yukarı (ENU) veya kuzey,
doğu, aşağı (NED) metrelerini verir:

```java
LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(39.933365, 32.859742, 938.25));
EnuCoordinate enu = frame.toEnu(new GeodeticCoordinate(40, 33, 1000));
System.out.println(enu.east());  // 11979.034…
System.out.println(enu.north()); // 7409.322…
System.out.println(enu.up());    // 46.204…

GeodeticCoordinate back = frame.fromEnu(enu);
System.out.println(back.height()); // 999.999…
```

`toNed` ve `fromNed` NED düzenini kullanır; `ecefToEnu`, `enuToEcef`,
`ecefToNed` ve `nedToEcef` ECEF ile çalışır. Doğu-kuzey düzlemi düzdür, yeryüzü
ise eğridir: başlangıçla aynı yükseklikteki bir nokta 1 km uzakta 8 cm, 100 km
uzakta 785 m aşağıda çıkar. Nesne değişmez; iş parçacıkları paylaşabilir.

## İki harita noktası arasındaki mesafe

```java
GeoPoint ankara = new GeoPoint(39.933365, 32.859742);
GeoPoint istanbul = new GeoPoint(41.008238, 28.978359);
GeodesicResult result = Geodesic.inverse(ankara, istanbul);

System.out.println(result.distanceMetres());
System.out.println(result.initialBearingDegrees());
```

`Geodesic.inverse` iki nokta arasındaki en kısa elipsoit geodeziğini
döndürür. Çözücü Charles Karney'in "Algorithms for geodesics" (J. Geodesy
87:43–55, 2013) yöntemidir; GeographicLib'in `Geodesic` ve `GeodesicLine`
sınıflarının altıncı mertebe serileri kullanılır. Kaynak dosyalar
GeographicLib türevi olduklarını ve MIT lisans metnini başlarında taşır.
Eski yinelemeli çözücü, atış (shooting) yedeği ve kesme yeri eğrisi
(cut-locus) sezgisi tamamen kaldırılmıştır.

Sonuç etiketleri sözleşmedir:

- `solver()` normalde `"karney-inverse"`, çakışık noktalarda `"identity"`.
- `algorithm()` her zaman `"ellipsoidal"`.
- `iterations()` ters problemde gerçekten kullanılan Newton/bisection
  yineleme sayısıdır; meridyen, ekvator ve çok kısa çizgi kapalı formlarında
  0'dır. `Geodesic.direct` her zaman `"karney-direct"` ve 0 iterasyon bildirir.
- `arcDegrees()`, `reducedLengthMetres()`, `geodesicScale12()`,
  `geodesicScale21()` ve `areaSquareMetres()`: a12 (°), m12 (m), M12, M21 ve
  S12 (m², geodezik ile ekvator arasındaki alan, GeographicLib tanımı).
  `GeodesicResult`, `DirectResult` ve `GeodesicPath` bunları kaydın sonunda
  taşır. Çakışık noktada ve sıfır mesafede 0, 0, 1, 1, 0; tam antipotta kuzey
  kutbu rotasının değerleri (a12 = 180, S12 = c²π).
- `bearingUncertaintyDegrees()` ve `areaUncertaintySquareMetres()` (`GeodesicResult`
  ve `GeodesicPath`): azimutların ve S12'nin kesin değerden en fazla ne kadar
  uzak olabileceği, `max(1e-11°, 1e-7 m / |m12|)` (en çok 180°) ve
  `rad(azimut belirsizliği) · min(2 c², s12² / 2) + 1e-14 c²`. Neredeyse antipodal noktalarda
  büyür; azimut tanımsızken `null`.

`ambiguous` alanı kesin bir kuralla hesaplanır. `lat1 + lat2 == 0` tam olarak
sağlanmalı ve aşağıdakilerden en az biri doğru olmalıdır:

1. `|lat1| == 90` (karşıt kutuplar);
2. `|lon12| == 180°`;
3. `f > 0` ve `|lon12| − lonCut > 1e-9°`, burada
   `lonCut = 180° · (1 − f · A3(eps) · cos(beta1))`,
   `tan(beta1) = (1 − f)·tan(lat1)`, `k2 = ep2 · sin²(beta1)`,
   `ep2 = e2/(1 − e2)`, `e2 = f(2 − f)`,
   `eps = k2 / (2·(1 + sqrt(1 + k2)) + k2)` ve `A3` Karney'in A3 serisidir.
   Ekvatorda bu koşul `|lon12| > (1 − f)·180°` olur.

Yakın karşıt ama tek çözümlü bir çizgi `ambiguous` değildir. `f < 0` (prolate)
elipsoitte yalnızca 1. ve 2. koşullar uygulanır; kesme yeri testi `f > 0`
için tanımlıdır. Tam karşıt noktalar (`lat1 = −lat2` ve `|lon12| = 180°`, ya
da karşıt kutuplar) kuzey kutbu üzerinden kanonik 0°/180° yönleriyle döner.
Prolate elipsoitte kutup rotası en kısa rota olmadığından, kutup çifti
dışındaki tam karşıt noktalarda çözülen azimutlar döner.

Küre de desteklenir; `f = 0` olan bir elipsoit aynı API ile kullanılabilir:

```java
Ellipsoid sphere = new Ellipsoid("SPHERE", 6_371_008.8, 0, 6_371_008.8);
GeodesicResult spherical = Geodesic.inverse(ankara, istanbul, sphere);
// spherical.distanceMetres() ≈ 349365.585
```

Eski `tolerance` ve `maxIterations` seçenekleri yalnızca JavaScript API'sinde
vardır; geriye dönük uyumluluk için kabul edilip doğrulanır, ancak çözücü
tarafından yok sayılır ve kullanımdan kaldırılmıştır. Java API'si bu
seçenekleri hiçbir zaman dışa açmamıştır.

## Harita çizgisi uzunluğu

```java
PolylineMeasurement measurement = Geodesic.measurePolyline(List.of(
    new GeoPoint(39.933365, 32.859742),
    new GeoPoint(40.2, 31.5),
    new GeoPoint(41.008238, 28.978359)
));
```

Tek bir ölçüm geodeziğini bir harita katmanında çizmek için eşit mesafe
aralıklı noktalar üretilebilir:

```java
GeodesicPath path = Geodesic.samplePath(
    new GeoPoint(39.933365, 32.859742),
    new GeoPoint(41.008238, 28.978359),
    25_000,
    2_049
);

System.out.println(path.distanceMetres());
System.out.println(path.points());
```

Noktalar yalnız çizim içindir; ölçüm `Geodesic.inverse` sonucundan gelir ve
üretilen ara noktalar aynı en kısa geodezik üzerindedir. `maxPoints` güvenlik
sınırı hedef segment boyunu geçersiz kılarsa etkin segment uzunluğu
`sampledMaximumSegmentMetres()` ile bildirilir.

Hesaplar iki boyutlu WGS 84 elipsoit yüzey mesafesidir. Web Mercator piksel
mesafesi, rhumb line, grid mesafesi veya yükseklik içeren 3B eğik mesafe
değildir.

## Hatalar

Geçersiz girdi `ConvertToolsException` fırlatır
(`IllegalArgumentException` alt sınıfı); `null` için yukarıdaki kural geçerlidir.
Bilinen istisnalar ve `NaN` ile `Infinity` için kodu JavaScript'ten ayrılan
çağrılar: [bilinen sınırlar](../../docs/KNOWN_LIMITATIONS.md#hata-kodu-yerine-başka-sonuç-veren-girdiler).
`code()` sabit bir `ErrorCode` döndürür; liste JavaScript çekirdeğinin
`ERROR_CODES` listesiyle ve `contracts/error-codes.json` ile aynıdır,
`contracts/error-cases.csv` iki dilde de aynı kodu doğrular. `Geodesic`
`NO_CONVERGENCE` fırlatmaz; kodu yalnız `TriaxialGeodesic.inverse` verebilir.

```java
try {
    Mgrs.decode("32NQQ7070975688");
} catch (ConvertToolsException error) {
    if (error.code() == ErrorCode.MGRS_SQUARE_NOT_IN_BAND) {
        // yerelleştirilmiş mesaj göster
    }
}
```

## Bütün sınıflar

Paketler `io.github.omcoskun.converttools` altındadır. `=` ile yazılan değer,
parametresi olmayan aşırı yüklemenin değeridir. Kayıtların (record) alanları
kendi adlarıyla okunur.

| Sınıf | Yöntemler | Sonuç |
|---|---|---|
| `coordinates.Coordinates` | `fromDecimalDegrees`, `fromDms`, `fromDdm`, `fromNmea` (enlem, boylam); `fromUtmUps` (zon, `north`/`south`, doğu, kuzey), `fromUtmBand` (zon, bant, doğu, kuzey), `fromUtmText` (tek metin); `fromMgrs`, `fromGars`, `fromGeoref` (kod) | `CoordinateSource` |
| | `results(kaynak veya nokta, MGRS hassasiyeti)`: bütün biçimler | `CoordinateResult` |
| | `toGeoPoint(kaynak veya nokta)`, `fromGeoPoint(nokta)`: `Geodesic`'in nokta türüne ve geri | `GeoPoint`, `CoordinatePoint` |
| `coordinates.format.DmsFormat` | `parse(metin, eksen)`, `parsePair(enlem, boylam)`: DD, DMS ve DDM metni | Derece, `CoordinatePoint` |
| | `formatDms(derece, eksen, basamak = 5)`, `formatDdm(derece, eksen, basamak = 7)` | Metin |
| `coordinates.format.NmeaFormat` | `parse(metin, eksen)`, `parsePair(enlem, boylam)`; `formatNmea(derece, eksen, basamak = 4)` | Derece, `CoordinatePoint`; metin |
| `coordinates.grid.Mgrs` | `encode(nokta, hassasiyet = 5)`, `encode(kaynak, hassasiyet)`, `encode(enlem, boylam, hassasiyet)`, `encode(GridCoordinate, hassasiyet)`; hassasiyet 0 (100 km) … 5 (1 m) | Metin |
| | `encode(GridCoordinate, enlem, hassasiyet)`: bant harfi bu enlemindir | Metin |
| | `decode(kod, center = true)`: kareyi çözer; `false` merkez yerine güneybatı köşesini verir | `GridCell` |
| | `format(kod)`: kodu boşluklarla yazar | Metin |
| `coordinates.grid.Gars` | `encode(nokta)`, `encode(boylam, enlem)`; `decode(kod)` | Metin; `AngularCell` |
| `coordinates.grid.Georef` | `encode(nokta, hassasiyet = 4)`, `encode(boylam, enlem, hassasiyet)`; `decode(kod)` | Metin; `AngularCell` |
| `coordinates.projection.UtmUps` | `forward(nokta)`, `forward(enlem, boylam)`: standart zonda UTM, kutuplarda UPS (zon 0) | `GridCoordinate` |
| | `inverse(zon, north, doğu, kuzey, latitudeLimit = true)`; `false` 80°G–84°K denetimini kaldırır | `CoordinatePoint` |
| | `gridFactors(nokta, zon = standart)` | `GridFactors` |
| | `utmForward(enlem, boylam, zon, north)`, `upsForward(enlem, boylam, north)`: zonu ve yarım küreyi siz seçersiniz, son parametreler yazılmayabilir | `GridCoordinate` |
| | `utmInverse(zon, north, doğu, kuzey, latitudeLimit = true)`, `upsInverse(north, doğu, kuzey)` | `CoordinatePoint` |
| | `standardUtmZone(enlem, boylam)`, `centralMeridian(zon)`, `latitudeBandIndex(enlem)` (C = −10 … X = 9) | Sayı |
| `coordinates.projection.CrsTransformer` | `transform(CrsPoint, hedef)`; `transform(kaynak, hedef, x, y)` | `CrsPoint`; `CrsTransformation` |
| | `describe(kod)`, `isSupported(kod)`, `normalizeEpsg(kod)`; `SUPPORTED_CRS_CODES`, gösterim için kısa liste `SUPPORTED_CRS` | `CrsDefinition`, `boolean`, metin; listeler |
| `coordinates.projection.Geocentric` | `geodeticToEcef(enlem, boylam, yükseklik = 0)`, `geodeticToEcef(nokta)`, `ecefToGeodetic(x, y, z)` | `GeocentricCoordinate`, `GeodeticCoordinate` |
| | `geodeticToEcef(GeodeticCoordinate, Ellipsoid)`, `ecefToGeodetic(GeocentricCoordinate, Ellipsoid)`: başka bir elipsoitte | Aynı |
| `coordinates.projection.LocalFrame` | `at(başlangıç)`, `origin`, `toEnu`, `fromEnu`, `toNed`, `fromNed`, `ecefToEnu`, `enuToEcef`, `ecefToNed`, `nedToEcef` | `EnuCoordinate`, `NedCoordinate`, `GeodeticCoordinate`, `GeocentricCoordinate` |
| `coordinates.turkiye.TurkiyeCrs` | `transform(CrsPoint, hedef)`, `describe(kod)`, `CODES` | `TurkiyeTransformation`, `CrsDefinition`, liste |
| `coordinates.model.CrsPoint` | Kurucular `geographic`, `geographic3D`, `geocentric`, `projected`; `crs`, `kind`, `latitude`, `longitude`, `height`, `easting`, `northing`, `x`, `y`, `z` | `CrsPoint` |
| `geodesy.Geodesic` | `inverse(başlangıç, bitiş)`, `direct(başlangıç, azimut, metre)`, `measurePolyline(noktalar)`, `samplePath(başlangıç, bitiş, enUzunParça = 25000, enÇokNokta = 2049)`; hepsi sonda `Ellipsoid` de alır | `GeodesicResult`, `DirectResult`, `PolylineMeasurement`, `GeodesicPath` |
| `geodesy.GeoPoint`, `geodesy.Ellipsoid` | `GeoPoint.normalizeLongitude(boylam)`; `Ellipsoid.WGS84` | |
| `geodesy.TriaxialGeodesic` | `inverse`, `direct`, `toCartesian`, `fromCartesian` | İçindeki kayıtlar: `Axes`, `Point`, `Cartesian`, `InverseResult`, `DirectResult` |
| `units.UnitConverter` | `convert(değer, kategori, birim, hedef, basamak)` | `UnitConversion` |
| `units.LengthConverter` | `convert(değer, birim, hedef, basamak)` | `UnitConversion` |
| `units.UnitCatalog` | `categories()`, `category(kimlik)`, `length()`; `UnitCategory`: `id`, `unit(kimlik)`, `units` | `UnitCategory`, `UnitDefinition` |
| `units.UnitDefinition` | `id`, `symbol`, `metresPerUnit`; `linear(kimlik, simge, oran)` bir tanım kurar | `UnitDefinition` |
| `units.Rational` | `of`, `parse`, `add`, `subtract`, `multiply`, `divide`, `format(basamak)`, `hasTerminatingDecimal`, `exactFractionDigits` | Kesin kesir |
| `ConvertToolsException`, `ErrorCode` | `code()`; 26 kod | |

`eksen`, `coordinates.format.CoordinateAxis` değeridir. Koordinat kayıtları
`coordinates.model` paketindedir. `CrsDefinition` `CrsKind` ve `AreaOfUse`
taşır; `CoordinateResult.resolution()` her `CoordinateFormat` için bir
`CoordinateResolution` verir. `CoordinateSource` ve `CoordinateResolution`'ın
kurucu yöntemleri (`point`, `gridPoint`, `gridCell`, `angularCell`, `area`;
`gridRounding`, `angularRounding`) vardır; olağan kullanımda gerekmez.

**İç sınıflar.** `coordinates.core` paketi, `TextInput`,
`coordinates.model.CrsCatalog` ve `Mgrs.gridOf` herkese açık görünür ama yalnız
kütüphanenin kendisi içindir; her sürümde değişebilir veya kalkabilir.

## Test

Maven gerekmez; CI ile aynı adımlar:

```bash
sh packages/core-java/scripts/test.sh
```

Betik kaynakları `javac --release 17 -encoding UTF-8 -Xlint:all -Werror` ile derler ve
test sınıflarını (liste betiğin içindedir) `contracts/` dosyalarına karşı
çalıştırır. `ThreadSafetyTest` aynı çağrıları 16 iş parçacığında aynı anda
yapar ve sonuçları tek iş parçacığınınkiyle karşılaştırır. `HoldoutTest`,
`contracts/test-vectors/holdout.txt` `enabled` olduğundan (depodaki durum)
GeodTest ve Geod3Test örneklemlerini denetler; `disabled` yazılırsa
`EvidenceTest` hata verir.
`ReferenceVectorTest` ayrıca `contracts/test-vectors/geodtest-sample.csv`
dosyasını 1e-7 m toleransla doğrular.

Karney'in tam `GeodTest.dat` seti (500.000 satır) isteğe bağlı bir ölçüm
aracıyla çalıştırılabilir; GitHub'da `.github/workflows/full-validation.yml`
(ayda bir, sürüm etiketinde ve elle çalışır) aynısını yapar:

```bash
OUT=$(mktemp -d)
find packages/core-java/src/main/java packages/core-java/src/test/java \
    -name '*.java' -print0 \
  | xargs -0 javac --release 17 -encoding UTF-8 -Xlint:all -Werror -d "$OUT"
java -cp "$OUT" io.github.omcoskun.converttools.GeodTestFullSet \
    /path/to/GeodTest.dat
```

Araç, JavaScript ölçüm betiğiyle aynı blok blok tabloyu (ters ve doğrudan
problem) yazdırır. Üç eksenli `Geod3Test-v1.txt` için karşılığı
`Geod3TestFullSet` sınıfıdır (aynı derleme, tüm çekirdeklerde paralel).
`Geod3TestFullSet <veri> <satırlar.tsv>` her satırın çıktısını
(`row s12 alp1 alp2 ambiguous closure x y z m12 M12 M21`) dosyaya yazar ve
hiçbir şeyi yargılamaz; satırları
`contracts/tools/validate-geod3test.mjs --java-rows <satırlar.tsv>`
JavaScript satırlarıyla aynı kodla yargılar.

Üç eksenli elipsoitte geodezik `TriaxialGeodesic` sınıfındadır
(`inverse`, `direct`, `toCartesian`, `fromCartesian`; kayıtlar `Axes`,
`Point`, `Cartesian`, `InverseResult`, `DirectResult`). `InverseResult`
son bileşen olarak `ambiguous` taşır: aynı uzunlukta birden çok en kısa
jeodezik varsa `true`, çakışık noktalarda `false`. JavaScript modülüyle aynı
kurallar: `docs/TRIAXIAL_VALIDATION.md`.

Değişiklikler: `packages/core-js/CHANGELOG.md` (iki çekirdek için ortak).
GeographicLib'den port edilen kodun listesi, MIT lisans metni ve EPSG veri seti
kaynağı jar'ın içinde `META-INF/THIRD_PARTY_NOTICES.md` dosyasındadır.
