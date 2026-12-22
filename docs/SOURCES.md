# Sources

All files were downloaded on 22 December 2026 with `scripts/prepare_motions.py`. The raw files are not in the repository. The app ships a derived file, `public/data/motions.bin`: mean removed, band-passed, cut to the strong part (32 s at most), rotated to east and north, resampled to 50 Hz, integrated to displacement for display.

## Recordings

| Earthquake | Stations | Source | Terms |
|---|---|---|---|
| Darfield 2010, Christchurch 2011, Kaikoura 2016 (New Zealand) | HORC, GDLC; CCCC, REHS; KEKS, WDFS | [GeoNet strong-motion products](https://www.geonet.org.nz/data/types/strong_motion) | CC BY 3.0 NZ. Acknowledgement: New Zealand GeoNet programme and its sponsors NHC, Earth Sciences NZ, LINZ, NEMA and MBIE |
| Norcia 2016 (Italy) | IV.T1299, 3A.MZ04 | [INGV FDSN web service](https://webservices.ingv.it) | CC BY 4.0. Network IV [doi 10.13127/SD/X0FXnH7QfY](https://doi.org/10.13127/SD/X0FXnH7QfY); network 3A [doi 10.13127/SD/ku7Xm12Yy9](https://doi.org/10.13127/SD/ku7Xm12Yy9) |
| Ridgecrest 2019 (California, USA) | CI.CCC, CI.CLC | [SCEDC](https://scedc.caltech.edu) | Free to use, reproduce and display with citation: [doi 10.7909/C3WD3xH1](https://doi.org/10.7909/C3WD3xH1), [doi 10.7914/SN/CI](https://doi.org/10.7914/SN/CI) |
| Anchorage 2018 (Alaska, USA) | NP.8027, NP.8036 | [EarthScope](https://service.earthscope.org) | US Geological Survey network NP, [doi 10.7914/SN/NP](https://doi.org/10.7914/SN/NP). No licence is listed with the DOI; treated as a US government work in the public domain |

Recordings from Japan, Türkiye and Chile were considered and left out: their terms do not allow passing data on, or state no licence.

## Methods

- Housner, G. W. (1963). The behavior of inverted pendulum structures during earthquakes. *BSSA* 53(2). Rocking equation used in the checks.
- Worden, C. B., Gerstenberger, M. C., Rhoades, D. A. and Wald, D. J. (2012). [Probabilistic relationships between ground-motion parameters and Modified Mercalli intensity in California](https://pubs.usgs.gov/publication/70044008). *BSSA* 102(1), 204–221. MMI = −1.60 + 3.70 log10 PGA (cm/s²) above log10 PGA = 1.57. The coefficients were checked against the [ShakeLib code](https://usgs.github.io/shakelib/_modules/shakelib/gmice/wgrw12.html).
- ASCE/SEI 7-16, eq. 13.3-1: the factor 1 + 2z/h for shaking on upper floors.
- 20 J as the line for a hazardous fragment: NATO AOP-39, as described in [this DTIC paper](https://ndia.dtic.mil/wp-content/uploads/2018/intexpsafety/PudlakPaper.pdf).

## Guidance

- Japan, Tokyo Fire Department: [share of injuries from furniture](https://www.tfd.metro.tokyo.lg.jp/content/000010466.pdf), [Kumamoto 2016](https://www.tfd.metro.tokyo.lg.jp/content/000011503.pdf) (29.2%)
- New Zealand, Natural Hazards Commission: [secure tall and heavy furniture](https://www.naturalhazards.govt.nz/be-prepared/tenants/secure-tall-and-heavy-furniture/)
- USA: [Ready.gov](https://www.ready.gov/earthquakes), [Earthquake Country Alliance](https://www.earthquakecountry.org/step1/)
- Italy, Civil Protection Department: [Io non rischio](https://emergenze.protezionecivile.gov.it/static/eeb63f30b2a5c7cfd35a1f3c52a00092/Pieg_IoNonRischioDPC2012.pdf)

## Set by the project

Furniture sizes and masses, book and box weights, friction ranges and the bracket strength are typical values chosen for this model. They are in `src/core/room.ts`, `src/core/bodies.ts` and `src/core/motion.ts`.
