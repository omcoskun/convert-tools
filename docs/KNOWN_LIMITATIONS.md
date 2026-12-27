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
| Datum dönüşümü yoktur. Bütün koordinatlar WGS 84 sayılır; ED50 koordinatı WGS 84 gibi verilirse uyarı çıkmaz | `transformCrs("EPSG:4230", "EPSG:4326", 32, 39)` | `UNSUPPORTED_CRS` |
| Desteklenen sistemler yalnız EPSG:4326, 3857, 326xx, 327xx, 5041 ve 5042'dir; `transformPoint` ayrıca 4979 ve 4978'i alır (1.2.0'dan sonra) | `transformCrs("EPSG:4326", "EPSG:5254", 30, 39)` | `UNSUPPORTED_CRS` |
| Yüksekliği olmayan nokta üç boyutlu sisteme çevrilmez (1.2.0'dan sonra) | `transformPoint({ crs: 4326, latitude: 39, longitude: 32 }, 4979)` | `INVALID_ARGUMENT` |
| Jeoit modeli yoktur. Yükseklik elipsoitten ölçülür, deniz seviyesinden değil | `geodeticToEcef(0, 0, 0)` | `x = 6378137` (elipsoit yüzeyi) |
| EPSG:3857 yalnız ±85,0511287798066° arasındadır | `transformCrs("EPSG:4326", "EPSG:3857", 32, 85.06)` | `OUTSIDE_CRS_DOMAIN` |
| UTM −80°…84° arasındadır ve nokta seçilen zonun ızgarasına düşmelidir (doğu 0…1.000 km). Sınır derece değil metredir: aynı uzaklık kuzeyde kabul, ekvatorda ret olabilir | EPSG:32636'ya (60°K, 41°D) ve (0°, 27°D) | Birincisi `945493.565 6678411.623`, ikincisi `OUTSIDE_UTM_DOMAIN` |
| MGRS'te en ince kare 1 m'dir | `encodeMgrs(39, 32, 6)` | `INVALID_PRECISION` |

## Sayısal doğruluk

Kesin değere karşı ölçülen farklar [doğruluk tablosundadır](../packages/core-js/README.md#doğruluk).
Doğruluğun düştüğü yerler:

**Dünya'dan çok uzak ECEF noktaları.** Fark yükseklikle büyür: 2.000 km'ye kadar
2,2 nm (ters 3,2 nm), 36.000 km'ye kadar 8,5 nm (ters 14 nm), 100.000 km'ye kadar
24 nm (ters 33 nm), 1.000.000 km'ye kadar 0,19 µm (ters 0,26 µm). Aralık başına
1500 rastgele nokta, iki dil.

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
| Kaynaktan ince hane istenirse ek haneler merkezindir | `36SVK88`, 1 m olarak | `36 T VK 85000 85000`, `mgrsFinerThanSource: true` |
| Eksi sıfır enlem güney yarı küre sayılır | `encodeMgrs(-0, 33)` ve `encodeMgrs(0, 33)` | `36MWE0000099999` ve `36NWF0000000000` |
| +180° boylam zon 1'dedir | `encodeMgrs(10, 180)` | `01PAM7107106908` |

GEOTRANS gibi yuvarlayan araçlar aynı nokta için bir metre farklı MGRS
yazabilir; ölçümü [ana README'dedir](../README.md#hangi-verilerle-test-edildi).

## Kütüphanenin fark edemediği girdi hataları

Bu girdiler geçerlidir; yanlış yerdeyse hata kodu çıkmaz. İlk iki tuzağa karşı,
1.2.0'dan sonraki sürümde değerleri adlarıyla verin:
`encodeMgrs({ latitude, longitude })`, `transformPoint({ crs, latitude, longitude }, hedef)`.

| Tuzak | Örnek girdi | Sonuç |
|---|---|---|
| Enlem ve boylam yer değiştirmiş. Türkiye'de ikisi de ±90° içinde olduğu için yakalanmaz | `encodeMgrs(32.859742, 39.933365)` (doğrusu `39.933365, 32.859742`) | `37SES8733036124` (doğrusu `36SVK8801520370`) |
| `transformCrs` sırası X/Y'dir: EPSG:4326 için önce boylam | `transformCrs("EPSG:4326", "EPSG:3857", 39.933365, 32.859742)` | (32,86°K, 39,93°D) noktası |
| Nokta her zaman ondalık ayırıcıdır | Doğu değeri `"500.000"` | 500 m (`"500,000"` ise `INVALID_NUMBER`) |
| ECEF değerleri kilometre yazılmış, ya da alıcının konumu yok (`0, 0, 0`). Tek belirti yüksekliktir; `transformPoint` iki boyutlu sisteme çevirirken `OUTSIDE_CRS_DOMAIN` verir (1.2.0'dan sonra) | `ecefToGeodetic(4114.477, 2657.676, 4072.917)` | 84,01°K, 32,86°D, yükseklik −6350 km |
| `fromUtmUps`'ta `S` güney yarı küredir, MGRS bandı değildir | `fromUtmUps(36, "S", 500000, 4420370)` | 50,37° güney; bant için `fromUtmBand` 39,93° kuzey verir |

JavaScript'te `noktalar.map(coordinateResults)` yazmayın: `map` ikinci parametre
olarak sırayı verir ve bu değer hassasiyet sayılır. Aynı iki nokta `36 S VJ` ve
`36 S VJ 1 1` olur.

## Üç eksenli elipsoit

| Sınır | Örnek girdi | Sonuç |
|---|---|---|
| Geodezik için a/c en çok 10'dur | `{ a: 10.1, b: 1, c: 1 }` | `INPUT_LIMIT_EXCEEDED` |
| Doğrudan çizgi en çok 20.000 adımdır (adım 0,4 c²/a) | `{ a: √2, b: 1, c: 1/√2 }`, uzunluk 2829 | `INPUT_LIMIT_EXCEEDED` |
| `y = 0` elipsi kararsızdır, sonuç sayı aralığını aşabilir | Aynı elipsoit, (0, 0) noktasından azimut 0, uzunluk 2262 | `INPUT_LIMIT_EXCEEDED` |
| Bazı çiftler yavaştır ve JavaScript'te o sırada başka iş çalışmaz | (10, 1, 1), (0, 0) → karşı kutbun yanı | 1,2 s işlemci süresi (yüklü makinede) |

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
| Adlı noktada `NaN`: iki dil farklı kod verir (1.2.0'dan sonra) | JavaScript `encodeGars({ latitude: NaN, longitude: 1 })` `INVALID_NUMBER`; Java `new CoordinatePoint(NaN, 1)` `LATITUDE_OUT_OF_RANGE` |
| Java: `null` metin veya nesne | `NullPointerException` (`null` birim `UNKNOWN_UNIT`, `null` kategori `UNKNOWN_UNIT_CATEGORY`) |
| Java: `GeoPoint.normalizeLongitude(Double.NaN)` | `NaN` |
| Java: `new TriaxialGeodesic.Cartesian(Double.NaN, 0, 0)` | Kayıt oluşur; `fromCartesian` onu `INVALID_NUMBER` ile reddeder |

Çok uzun girdiler sınırlıdır: 4096 haneden uzun sayı ve ±1000'den büyük üs
`INPUT_LIMIT_EXCEEDED`, 60'tan büyük ondalık hassasiyet `INVALID_PRECISION`
verir.

## Test kapsamının sınırları

- CI'daki 40.000 girdilik JavaScript/Java karşılaştırması üç eksenli geodeziği
  ve çok parçalı çizgi işlevlerini kapsamaz; onları sözleşme dosyaları ve birim
  testleri denetler.
- Bağımsız veri setlerinin çoğu depoda değildir; hangilerinin yeniden
  üretilebildiği [ana README'de](../README.md#hangi-verilerle-test-edildi) yazar.
