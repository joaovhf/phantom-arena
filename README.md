# Phantom Arena: Reality Combat

Combate tático em realidade aumentada no navegador, sozinho contra bots ou com até 8 pessoas **no mesmo ambiente**. Só na horizontal. Site estático, sem etapa de build.

## Jogar sozinho
1. Abra o link no celular (Chrome no Android, Safari no iPhone) e toque em **Jogar contra bots**.
2. Escolha modo e dificuldade, depois **Jogar com a câmera** e aceite câmera e movimento.
3. Marque o ponto A e o ponto B no chão, mapeie paredes, portas e móveis (ou escolha espaço aberto) e comece.
Sem câmera por perto? **Treinar sem câmera** usa um ambiente virtual.

## Conectar dois celulares
1. Ligue os dois na mesma rede Wi‑Fi. No primeiro: **Criar partida**, modo, **Abrir sala**.
2. No segundo: leia o QR Code ou toque em **Entrar** e digite o código de 6 caracteres.
3. O anfitrião toca em **Alinhar e mapear o ambiente** e marca A e B em dois detalhes do chão, com 2 m ou mais entre eles. Depois mapeia o local.
4. O convidado toca em **Alinhar meu aparelho** e marca **os mesmos A e B, na mesma ordem**. O jogo compara as distâncias e avisa se não bater.
5. Com todos alinhados, o anfitrião inicia. O jogo precisa ficar aberto no aparelho do anfitrião.

Alternativa aos dois pontos: `marcador.html` impresso (quadrado preto com 15 cm).

## Arquitetura
| Parte | Onde |
|---|---|
| Rastreamento: WebXR (Android), 8th Wall SLAM (iPhone), giroscópio, treino | `js/ar/` |
| Mundo, navegação, cobertura, bots, combate | `js/sim/` (JS puro, roda em Node) |
| Autoridade da partida, no aparelho anfitrião | `js/host.js` |
| WebRTC (PeerJS) com relay MQTT cifrado de reserva | `js/net/net.js` |
| Armas, mãos, soldados, efeitos, som | `js/art/`, `assets/` |
| Interface e identificação acima da cabeça | `js/app.js`, `js/ui/` |

## Testes
`node test/sim-all.mjs`, `node test/host-test.mjs`, `node test/net-test.mjs rtc`, `node test/ui-solo.mjs`, `node test/mp.mjs`. Os de navegador usam Playwright.

Licenças de modelos, sons e bibliotecas: `assets/CREDITS.md`.
