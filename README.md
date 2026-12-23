# Phantom Arena: Reality Combat

Combate tático em realidade aumentada no navegador, sozinho contra bots ou com até 8 pessoas **no mesmo ambiente**. Só na horizontal. Site estático, sem etapa de build.

## Jogar sozinho
1. Abra o link no celular (Chrome no Android, Safari no iPhone) e toque em **Jogar contra bots**.
2. Escolha modo e dificuldade, depois **Jogar com a câmera** e aceite câmera e movimento.
3. Gire devagar mostrando paredes e móveis: o jogo reconhece sozinho. Toque em **Começar** quando quiser; o reconhecimento continua durante a partida.
Sem câmera por perto? **Treinar sem câmera** usa um ambiente virtual.

## Conectar dois celulares
1. Ligue os dois na mesma rede Wi‑Fi. No primeiro: **Criar partida**, modo, **Abrir sala**.
2. No segundo: leia o QR Code ou toque em **Entrar** e digite o código de 6 caracteres.
3. O anfitrião toca em **Abrir a câmera**, escolhe **Automático** e mostra o ambiente.
4. O convidado toca em **Alinhar com o anfitrião**, encosta o celular em cima do celular dele (os dois na horizontal, apontando para o mesmo lado) e os dois andam juntos dois passos. Ninguém marca pontos.
5. Com todos alinhados, o anfitrião inicia. O jogo precisa ficar aberto no aparelho do anfitrião.

Alternativas: dois pontos no chão com um terceiro de conferência, ou `marcador.html` impresso (quadrado preto com 15 cm).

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
`node test/sim-all.mjs`, `node test/host-test.mjs`, `node test/net-test.mjs rtc`, `node test/ui-solo.mjs`, `node test/mp.mjs`, `node test/align.mjs`. A auditoria independente está em `test/audit/`. Os de navegador usam Playwright.

## Limitações conhecidas
- O relay de reserva cifra o tráfego com uma chave derivada do código da sala. Quem tem o código e altera o próprio programa consegue se passar por outro convidado nesse caminho. Jogue com pessoas de confiança.
- O anfitrião é um dos celulares: se ele fechar o jogo, a partida acaba. Em segundo plano, ela para.
- No giroscópio não há deslocamento: cada pessoa joga parada no lugar.
- No iPhone, o reconhecimento usa pontos visuais: paredes lisas, sem quadros nem textura, podem não ser encontradas. Há correção à mão.
- No giroscópio não há reconhecimento do ambiente.

Licenças de modelos, sons e bibliotecas: `assets/CREDITS.md`.
