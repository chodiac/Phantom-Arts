FLOWSTATE - statični sajt (v2 redizajn)
=======================================

Fajlovi
-------
index.html               glavna stranica (hero, studio, usluge, formati, radovi, proces, kontakt)
cenovnik.html            posebna stranica sa celim cenovnikom
assets/css/main.css      tokeni, layout, sekcije, responsive
assets/css/cenovnik.css  stilovi za cenovnik stranicu
assets/js/main.js        GSAP / ScrollTrigger / Lenis interakcije + kontakt forma
assets/img/              optimizovane (WebP) slike radova, logoi klijenata, znak
assets/brand/            logo, favicon, manifest, hero video (flowstate-cinematic.mp4)
CNAME                    domen za GitHub Pages (flowstate.rs)

Lokalni pregled
---------------
PowerShell:  ./serve.ps1  ->  http://localhost:5173
(serve.ps1 podržava Range zahteve, potrebne da video može da se premotava)

Bekap prethodne verzije
-----------------------
D:\CLAUDE\phantom-arts-backup-2026-11-29  (kompletan folder pre redizajna)
Na GitHub-u je stara verzija u istoriji: commit bb87f7a

Hero video
----------
Igra jednom do kraja. Posle toga su to dva zamrznuta kadra: prvi kadar dok je
video preko celog ekrana i poslednji kadar (logo) kad sleti u kvadrat.

Dodavanje novog rada
--------------------
U index.html kopiraj jedan <article class="wc" ...> blok u sekciji #radovi,
promeni --i (redni broj), tekst, link i slike (assets/img/*.webp).

Kontakt forma
-------------
Šalje preko FormSubmit-a na flowstate.srbija@gmail.com (main.js -> initForm).
Prvo slanje traži aktivaciju: klikni link u mejlu koji stigne od FormSubmit-a.

Pokazivanje animacija uprkos OS "reduce motion" podešavanju je namerno
uključeno. Za isključivanje animacija dodaj ?reduce na URL.
