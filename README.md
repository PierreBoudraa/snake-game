# La Bande à Moustache

Un jeu de serpent dans l'univers **Chats contre Chiens** : Duc Moustache recrute tous les chats du salon. Chaque poisson attire un nouveau chaton dans la file… mais les chiens de Brutus rôdent sur le tapis.

![Aperçu du jeu](public/screenshots/apercu.png)

## Contrôles

- **Flèches / ZQSD** (ou glisser sur mobile) : diriger la bande
- **P / Échap** : pause · **M** : couper le son

## Ce qu'il y a dedans

- Déplacement fluide (interpolé entre les cases) et file d'attente des virages : plus de demi-tours ratés
- Combos (jusqu'à x5) si on enchaîne les poissons
- Poisson doré (bonus temporaire) et pelote de laine (ralenti)
- Niveaux : tous les 8 poissons, des cartons et des plantes apparaissent, puis des chiens qui patrouillent
- Écran titre animé (la bande joue toute seule), record sauvegardé, sons et musique synthétisés

## Lancer le projet

```bash
npm install
npm run dev
```

## Technique

Next.js + TypeScript, rendu Canvas 2D, boucle à pas fixe (120 Hz). Le moteur partagé (`app/engine`) et l'écran de menu (`app/components/GameShell.tsx`) sont communs à tous les jeux de l'univers.

## Crédits

- Personnages : planches « Chats contre Chiens » (dossier `dessins`), découpées en sprites dans `public/art`.
- Police : Luckiest Guy, Astigmatic — licence Apache 2.0 (`public/fonts/LuckiestGuy-LICENSE.txt`).
