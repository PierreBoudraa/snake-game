"use client";

import GameShell from "./components/GameShell";
import { createSnake } from "./game/snake";

export default function Home() {
  return (
    <GameShell
      title="La Bande à Moustache"
      subtitle="Duc Moustache recrute tous les chats du salon. Chaque poisson attire un nouveau membre dans la bande… mais attention aux chiens de Brutus !"
      storageKey="snake"
      accent="#c98bff"
      heroes={["hero-moustache", "cat-crown", "cat-headphones", "cat-glasses"]}
      controls={[
        ["Flèches / ZQSD", "Diriger la bande"],
        ["Glisser", "Diriger (mobile)"],
        ["P / Échap", "Pause"],
        ["M", "Couper le son"],
      ]}
      create={createSnake}
    />
  );
}
