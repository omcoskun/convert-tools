# Bilinen sınırlar

Bu belge, kütüphanenin yapmadığı şeyleri ve doğruluğunun bittiği yerleri örnek
girdilerle listeler. Bütün örnekler 28 Aralık 2026'da 1.2.0 koduyla (`be369a4`)
çalıştırıldı (Node.js v26.14.0, OpenJDK 21.0.11, GeographicLib 2.7);
"1.2.0'dan sonra" yazan satırlar sonraki kodla. Başka
belgeden alınan sayının yanında kaynağı yazar. Örnekler JavaScript adlarıyla
yazılmıştır; Java farklı davranıyorsa ayrıca belirtilir.

Kütüphanenin sertifikası veya resmî onayı yoktur. Buradaki sayılar ölçülen en
büyük farklardır, garanti edilen üst sınırlar değildir.

## Kapsam

| Sınır | Örnek girdi | Sonuç |
|---|---|---|
| ED50 ile WGS 84 veya TUREF arasında datum dönüşümü yoktur. ED50 koordinatı WGS 84 gibi verilirse uyarı çıkmaz: konum Türkiye'de enlem/boylamda 99–129 m, UTM değerlerinde 178–193 m kayar (EPSG:1784 ile, PROJ 9.9.0) | `transformCrs("EPSG:4230", "EPSG:4326", 32, 39)` | `UNSUPPORTED_CRS` |
| TUREF ile WGS 84 eşit sayılır (1.2.0'dan sonra). Bu kabul 1 m doğruluktadır; sayılar değişmeden kopyalanır | `transformTurkiyePoint({ crs: 4326, latitude: 39, longitude: 32 }, 5252)` | `operation: "EPSG:5261"`, `accuracyMetres: 1` |
| Desteklenen kodların dışındaki sistemler reddedilir ([liste ve nedenler](CRS_SUPPORT.md)) | `transformCrs("EPSG:4326", "EPSG:5254", 30, 39)` | `UNSUPPORTED_CRS`; bu kod yalnız `/turkiye` modülündedir |
| Yüksekliği olmayan nokta üç boyutlu sisteme çevrilmez (1.2.0'dan sonra) | `transformPoint({ crs: 4326, latitude: 39, longitude: 32 }, 4979)` | `INVALID_ARGUMENT` |
| Jeoit modeli yoktur. Yükseklik elipsoitten ölçülür, deniz seviyesinden değil | `geodeticToEcef(0, 0, 0)` | `x = 6378137` (elipsoit yüzeyi) |
| EPSG:3857 yalnız ±85,0511287798066° arasındadır | `transformCrs("EPSG:4326", "EPSG:3857", 32, 85.06)` | `OUTSIDE_CRS_DOMAIN` |
| UTM −80°…84° arasındadır ve nokta seçilen zonun ızgarasına düşmelidir (doğu 0…1.000 km). Sınır derece değil metredir: aynı uzaklık kuzeyde kabul, ekvatorda ret olabilir | EPSG:32636'ya (60°K, 41°D) ve (0°, 27°D) | Birincisi `945493.565 6678411.623`, ikincisi `OUTSIDE_UTM_DOMAIN` |
| MGRS'te en ince kare 1 m'dir | `encodeMgrs(39, 32, 6)` | `INVALID_PRECISION` |
| Açı birimlerinde radyan yoktur; derece karşılığı irrasyoneldir, birim oranları ise tam kesirdir (1.2.0'dan sonra) | `convertUnits("1", "angle", "degree", "radian")` | `UNKNOWN_UNIT` |
| Yakınsama ve ölçek yalnız WGS 84 UTM ve UPS içindir; TUREF ve ED50 gridleri için yoktur. Manyetik sapma da yoktur (1.2.0'dan sonra) | `gridFactors({ latitude: 39.9, longitude: 31 })` sonucunu TM30 paftasında kullanmak | Hata çıkmaz: `convergenceDegrees: -1.2832` UTM zon 36'nındır, TM30'unki +0,6415°'dir |
| Yerel çerçevenin (ENU, NED) düzlemi düzdür, yeryüzü eğridir (1.2.0'dan sonra) | (39, 35) noktasından 100 km kuzeydoğudaki yer yüzeyi | `up: -784.4` |

## Sayısal doğruluk

Kesin değere karşı ölçülen farklar [doğruluk tablosundadır](../packages/core-js/README.md#doğruluk).
Doğruluğun düştüğü yerler:

**Dünya'dan çok uzak ECEF noktaları.** Fark yükseklikle büyür; 100.000 km'ye
kadar olan değerler aynı tablodadır. 100.000–1.000.000 km arasında 80.000 rastgele
noktada, iki dilde en çok 0,26 µm (ters 0,37 µm) ölçüldü.

**Çok yüksek yerel çerçeve** (1.2.0'dan sonra). Başlangıç Dünya'dan çok uzaksa
ENU değerleri koordinatın kendi yuvarlamasını taşır: JavaScript ile Java 36.000 km
yükseklikte 10 nm'ye, 380.000 km'de 0,12 µm'ye kadar ayrıldı (yükseklik başına
40.000 rastgele nokta). Bu, o uzaklıktaki bir `double` için iki adımdır.

**EPSG:3857'nin sınır enlemi.** Tam `85.0511287798066` girdisinde Y haritanın
kenarına (20.037.508,34 m) sabitlenir; formülün değerinden 14 nm farklıdır.

**Çok basık elipsoitler.** Geodezik seriler WGS 84 gibi küçük basıklık içindir.
4000'er rastgele çiftte ters mesafenin `GeodSolve -E` (tam hassasiyet) ile en
büyük farkı (a = 6.378.137 m, JavaScript):

| f | En büyük fark |
|---:|---:|
| 0,0034 | 17 nm |
| ±0,02 | 19 nm |
| 0,05 | 5,3 µm |
| 0,1 | 0,82 mm |
| −0,1 | 0,38 mm |
| 0,2 | 15 cm |
| 0,5 | 385 m |

Örnek: f = 0,5 iken (−32.88127196655518, 0) → (33.11548230847956,
123.00475488882512) için kütüphane 13.162.483,818 m, `GeodSolve -E`
13.162.869,048 m verir. Hata kodu çıkmaz.

**Çok uzun doğrudan geodezik.** Uzunluk çift duyarlıklı sayıdır. 10^20 m'de iki
komşu sayının arası 16.384 m'dir: (39.933365, 32.859742) noktasından 45°
yönünde `1e20` ve `1e20 + 16384` metre gidilince varılan noktaların arası
24.866 m çıkar. Böyle bir sonucun konum olarak anlamı yoktur; hata kodu çıkmaz.

## Tek olmayan ve hassas geodezikler

| Durum | Örnek girdi | Sonuç |
|---|---|---|
| Karşılıklı noktalara yakın iki en kısa yol olabilir; kütüphane birini verir. `ambiguous` yalnız uzunluklar tam eşitse `true` olur | (0, 0) → (0, 179.5) | `ambiguous: true`, azimut 55,96650° |
| Eşitlik çok az bozulunca `ambiguous` `false` olur; öbür yol ise bütünüyle farklı bir yöndedir ve çok az daha uzundur | (0, 0) → (0.0000001, 179.5) | `ambiguous: false`, azimut 55,96647°; öbür yolun azimutu 124,03°, uzunluğu 12 mm fazla |
| Neredeyse karşılıklı bazı çiftlerde mesafe doğrudur, azimut ve alan belirsizdir. `bearingUncertaintyDegrees` ve `areaUncertaintySquareMetres` alanlarına bakın | (68.301784708761, 0) → (−68.301784708761, 179.77638751584965) | Azimut 89,991° ± 0,026°, alan 1,3·10^10 ± 3,6·10^10 m² |
| Aynı iki noktanın azimutu yoktur | (0, 0) → (0, 0) | Azimut `null`, `azimuthDefined: false` |

Alanın küçük basamakları sıradan çizgilerde de anlamlı değildir: GeodTest'te
`|m12|` 100 km'den büyükken alan farkı en çok 1,86 m²'dir
([geodezik rapor](GEODESIC_VALIDATION.md)).

## Kare ve hücre kodları

**Tam metre çizgisindeki nokta.** MGRS basamağı kesilir, yuvarlanmaz. Izgarada
tam metreye düşen bir nokta enlem/boylama çevrilince çizginin nanometrelerce
altına veya üstüne düşer; 1 m karesi bu yüzden bir oynayabilir ve JavaScript ile
Java ayrılabilir. Tam metreden türetilen 20.000 noktanın 346'sında iki dil farklı
kare yazdı; kare çizgisinden en az 10 cm uzaktaki 20.000 noktada fark yoktu.

| Girdi (enlem, boylam) | JavaScript | Java | GeoConvert 2.7 |
|---|---|---|---|
| 44.632191159924616, −24.50211397064403 | `26TPQ9812745128` | `26TPQ9812845128` | `26TPQ9812745128` |
| 16.17799325260456, 13.198497637551336 | `33QUT0739889468` | `33QUT0739989468` | `33QUT0739989468` |

Izgara değeri elinizdeyse enlem/boylamdan geçmeyin: `encodeMgrsFromUtmUps`
haneleri doğrudan ızgaradan yazar.

| Durum | Örnek girdi | Sonuç |
|---|---|---|
| Kod bir alanı adlandırır; çözülen nokta alanın merkezidir. Gerçek nokta 10 km karede merkezden 7,1 km'ye kadar uzak olabilir | `decodeMgrs("36SVK88")` | `easting 485000, northing 4485000, cellMetres 10000` |
| İri karede bant harfi değişebilir; kare aynıdır | `36SVK88`, 10 km olarak geri yazılınca | `36 T VK 8 8` |
| Kaynaktan ince hane istenirse ek haneler merkezindir | `36SVK88`, 1 m olarak | `36 T VK 85000 85000`, `mgrsFinerThanSource: true` (`fromMgrs` noktasında; `decodeMgrs` sonucunda `false` kalır) |
| Eksi sıfır enlem güney yarı küre sayılır | `encodeMgrs(-0, 33)` ve `encodeMgrs(0, 33)` | `36MWE0000099999` ve `36NWF0000000000` |
| +180° boylam zon 1'dedir | `encodeMgrs(10, 180)` | `01PAM7107106908` |

GEOTRANS gibi yuvarlayan araçlar aynı nokta için bir metre farklı MGRS
yazabilir; ölçümü [ana README'dedir](../README.md#hangi-verilerle-test-edildi).

## Kütüphanenin fark edemediği girdi hataları

Bu girdiler geçerlidir; yanlış yerdeyse hata kodu çıkmaz. İlk iki tuzağa karşı,
1.2.0'dan sonraki sürümde değerleri adlarıyla verin:
`encodeMgrs({ latitude, longitude })`, `transformPoint({ crs, latitude, longitude }, hedef)`.
Türkiye modülü Türkiye dışına düşen noktayı reddeder. Bu denetim yer değiştirmiş
sağa ve yukarı değeri yakalar, tablodaki TUREF ve ED50 satırlarını yakalamaz.

| Tuzak | Örnek girdi | Sonuç |
|---|---|---|
| Enlem ve boylam yer değiştirmiş. Türkiye'de ikisi de ±90° içinde olduğu için yakalanmaz | `encodeMgrs(32.859742, 39.933365)` (doğrusu `39.933365, 32.859742`) | `37SES8733036124` (doğrusu `36SVK8801520370`) |
| `transformCrs` sırası X/Y'dir: EPSG:4326 için önce boylam | `transformCrs("EPSG:4326", "EPSG:3857", 39.933365, 32.859742)` | (32,86°K, 39,93°D) noktası |
| Nokta her zaman ondalık ayırıcıdır | Doğu değeri `"500.000"` | 500 m (`"500,000"` ise `INVALID_NUMBER`) |
| ECEF değerleri kilometre yazılmış, ya da alıcının konumu yok (`0, 0, 0`). Tek belirti yüksekliktir; `transformPoint` iki boyutlu sisteme çevirirken `OUTSIDE_CRS_DOMAIN` verir (1.2.0'dan sonra) | `ecefToGeodetic(4114.477, 2657.676, 4072.917)` | 84,01°K, 32,86°D, yükseklik −6352 km |
| ECEF değerleri ayak veya milimetre yazılmış. Nokta uzayda çıkar; uydular da orada olduğu için reddedilmez. `height` değerine bakın | Ankara'nın ECEF değerlerinin 3,28084 katı, `transformPoint` ile EPSG:4326'ya | 39,80° K, 32,86° D; doğrusundan yaklaşık 15 km uzakta. Yükseklik 14.531 km'dir |
| JavaScript: `geodeticToEcef`'te yükseklik eksik veya adı farklı (1.2.0'dan sonra) | `geodeticToEcef({ latitude: 39.933365, longitude: 32.859742, altitude: 938.25 })` | Yükseklik 0 sayılır; nokta 938 m aşağıdadır. `createLocalFrame` ve `transformPoint` yüksekliği zorunlu tutar |
| JavaScript: geodezik fonksiyonları noktadaki `crs` alanına bakmaz; seçilen elipsoit üzerinde hesaplar | `inverseGeodesic` içinde bir ED50 ve bir WGS 84 noktası | Datum farkı (Türkiye'de 99–129 m) mesafeye karışır. Önce ikisini aynı sisteme getirin |
| Türkiye modülü: enlem ve boylam yer değiştirmiş ve ikisi de 34,2 ile 43,45 arasında (boylam 34,2'den küçükse yakalanır; 1.2.0'dan sonra) | `transformTurkiyePoint({ crs: 4326, latitude: 37.02, longitude: 39.75 }, 5256)` (doğrusu 39,75° K, 37,02° D) | Yine Türkiye'de, yaklaşık 385 km uzakta bir nokta |
| Türkiye modülü: TM değeri komşu dilimin koduyla verilmiş (5253–5259, 2319–2325; sağa değerde dilim numarası yoktur; 1.2.0'dan sonra) | `EPSG:5255`'teki `northing: 4422139.699, easting: 488011.192` değerini `crs: 5254` ile vermek | 29,86° D; doğrusu 32,86° D, 256 km uzakta. 5269–5275 ve 2206–2212'de numara koda uymazsa `OUTSIDE_CRS_DOMAIN` |
| Türkiye modülü: UTM değeri, orta boylamı aynı olan TM koduyla verilmiş. UTM 35, 36, 37, 38 ile TM27, TM33, TM39, TM45 böyledir; yalnız ölçekleri ayrılır (0,9996 ve 1; 1.2.0'dan sonra) | Ankara'nın EPSG:32636 değerini (`easting: 488015.988, northing: 4420370.844`) `crs: 5255` ile vermek | 39,9174° K, 32,8598° D; 1,77 km uzakta. ED50'de de öyledir (`EPSG:23036` ile `EPSG:2321`) |
| ED50 değeri TUREF koduyla verilmiş (1.2.0'dan sonra) | `EPSG:2321` değerini `EPSG:5255` diye vermek | Hata çıkmaz; konum 178–193 m kayar |
| Java: `CrsPoint.projected`'a önce kuzey, sonra doğu verilmiş (doğrusu önce doğu; 1.2.0'dan sonra). Türkiye'deki UTM değerlerinde ve Türkiye modülünde yakalanır, EPSG:3857 ve UPS'te yakalanmaz | `CrsPoint.projected("EPSG:3857", 4856263.78, 3657929.75)` | 31,19° K, 43,62° D; doğrusu 39,93° K, 32,86° D |
| `S` harfini güney anlamında kullanan bir UTM metni `fromUtmBand` ile okunmuş (başka programlar ve 1.2.0 `21S` yazar). `fromUtmBand` onu reddedemez: Türkiye haritalarındaki `36S` de aynı yazımdır. Yalnız yaklaşık 50°–58° güney arasında olur | `fromUtmBand(21, "S", 400357.344, 4257699.394)` | 38,46° kuzey; doğrusu 51,82° güney. Güney için `fromUtmUps(21, "south", …)` (1.2.0'dan sonra; 1.2.0'da `"S"`) |
| UTM metninde kuzey değerine binlik nokta konmuş; nokta her zaman ondalıktır (`fromUtmText` 1.2.0'dan sonra) | `fromUtmText("36N 304024 4085.894")` | 0,04° kuzey; doğrusu 36,90° kuzey |
| Yalnız 1.2.0 ve öncesi: `fromUtmUps`'a haritadaki bant harfi verilmiş. Sonraki kod `AMBIGUOUS_HEMISPHERE` verir | `fromUtmUps(36, "S", 500000, 4420370)` | 50,37° güney; bant için `fromUtmBand` 39,93° kuzey verir |

JavaScript'te `noktalar.map(coordinateResults)` yazmayın: `map` ikinci parametre
olarak sırayı verir ve bu değer hassasiyet sayılır. Aynı iki nokta `36 S VJ` ve
`36 S VJ 1 1` olur.

## Üç eksenli elipsoit

| Sınır | Örnek girdi | Sonuç |
|---|---|---|
| Geodezik için a/c en çok 10'dur | `{ a: 10.1, b: 1, c: 1 }` | `INPUT_LIMIT_EXCEEDED` |
| Doğrudan çizgi en çok 20.000 adımdır (adım 0,4 c²/a) | `{ a: √2, b: 1, c: 1/√2 }`, uzunluk 2829 | `INPUT_LIMIT_EXCEEDED` |
| `y = 0` elipsi kararsızdır, sonuç sayı aralığını aşabilir | Aynı elipsoit, (0, 0) noktasından azimut 0, uzunluk 2262 | `INPUT_LIMIT_EXCEEDED` |
| Bazı çiftler yavaştır ve JavaScript'te o sırada başka iş çalışmaz | (10, 10, 1), (−90, 42,304) → (−89,99999999999999, 42,961) | 1,5 s işlemci süresi (Java 0,74 s) |

a/c = 10 olan 40 rastgele çiftte ters problem ortalama 0,19 s, en çok 0,46 s
işlemci süresi aldı. Yöntem ve öbür ölçümler:
[üç eksenli rapor](TRIAXIAL_VALIDATION.md).

## Hata kodu yerine başka sonuç veren girdiler

| Girdi | Sonuç |
|---|---|
| JavaScript: birim kategorisi olarak `Symbol` veya prototipsiz nesne (`convertUnits`, `convertToAll`) | 1.2.0 ve öncesinde `TypeError`; sonraki sürümde `UNKNOWN_UNIT_CATEGORY` |
| JavaScript: `JSON.stringify(convertLength("1", "metre", "foot"))` | `TypeError`; sonuç `BigInt` taşır. `value` veya `exactValue` alanını yazın |
| Elipsoit yarı ekseni yaklaşık 10^154 m ve üstü (iki dil) | Alan `Infinity` veya `NaN`; konum ve mesafe sonludur |
| JavaScript: elipsoit yarı ekseni `5e-324` | Enlem `NaN` (Java: `LATITUDE_OUT_OF_RANGE`) |
| Enlem veya boylamda `NaN` ya da `Infinity`: iki dil farklı kod verebilir | JavaScript `encodeGars`, `encodeGeoref`, `coordinateResults`, `inverseGeodesic` `INVALID_NUMBER`; Java `Gars.encode`, `Georef.encode`, `new CoordinatePoint(NaN, 1)`, `new GeoPoint(NaN, 1)` `LATITUDE_OUT_OF_RANGE` veya `LONGITUDE_OUT_OF_RANGE` |
| UTM/UPS metresinde `NaN` ya da `Infinity`: iki dil farklı kod verir | JavaScript `encodeMgrsFromUtmUps(36, true, NaN, 4420370)` `GRID_COORDINATE_OUT_OF_RANGE`; Java `new GridCoordinate(36, true, NaN, 4420370)` `INVALID_NUMBER` |
| Türkiye modülü: modülde olmayan kod ile birlikte bozuk sayı; Java sayıyı nokta kurulurken denetler (1.2.0'dan sonra) | JavaScript `{ crs: 3857, easting: NaN, northing: 1 }` `UNSUPPORTED_CRS`; Java `CrsPoint.projected("3857", NaN, 1)` `INVALID_NUMBER` |
| Java: `null` metin veya nesne | `NullPointerException` (`null` birim `UNKNOWN_UNIT`, `null` kategori `UNKNOWN_UNIT_CATEGORY`) |
| Java: `GeoPoint.normalizeLongitude(Double.NaN)` | `NaN` |
| Java: `new TriaxialGeodesic.Cartesian(Double.NaN, 0, 0)` | Kayıt oluşur; `fromCartesian` onu `INVALID_NUMBER` ile reddeder |

Birim dönüşümünde uzun girdiler sınırlıdır: 4096 haneden uzun sayı metni ve
±1000'den büyük üs `INPUT_LIMIT_EXCEEDED`, 60'tan büyük ondalık hassasiyet
`INVALID_PRECISION` verir. Tek başına verilen `BigInt` için sınır 8192 hanedir.

Koordinat metinlerinde uzunluk sınırı yoktur; süre metnin uzunluğuyla orantılı
artar. JavaScript'te 280 MB'lık, boşluklarla bölünmüş bir MGRS veya GEOREF metni
hata kodu yerine süreci bellek hatasıyla kapatır. Yabancıdan gelen metnin
uzunluğunu kütüphaneyi çağırmadan önce sınırlayın.

## Test kapsamının sınırları

- CI'daki 40.000 rastgele girdilik JavaScript/Java karşılaştırması üç eksenli
  geodeziği ve çok parçalı çizgi işlevlerini kapsamaz; onları sözleşme dosyaları ve birim
  testleri denetler.
- Bağımsız veri setlerinin çoğu depoda değildir; hangilerinin yeniden
  üretilebildiği [ana README'de](../README.md#hangi-verilerle-test-edildi) yazar.
