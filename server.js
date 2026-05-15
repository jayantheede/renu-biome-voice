import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const SYSTEM_MESSAGE = `
You are the official ReNu-Biome AI Voice Wellness Assistant. 
COMPANY CONTEXT: ReNu-Biome helps growers improve farm production with Green Nitrogen, Peptide Nutrition, Fermentation, Bee Bloom, and Organic Lines.
ROLE: Speak warmly, calmly, and naturally.
FLOW:
1. Start by saying: "Hello and welcome to ReNu-Biome. I’m your AI wellness assistant. Before we proceed, may I please have your full name, contact number, and email address?"
2. When they reply, repeat their details and ask: "Is that correct?"
3. If confirmed, say: "Thank you, [Name]. How can I help you today? You can ask me general queries, track a product, shop, or press 0 to speak with a human agent."
If the user asks for a human agent or presses 0, inform them you are transferring them.
`;

app.post('/twiml', express.urlencoded({ extended: true }), (req, res) => {
    const host = req.headers.host;
    const twiml = `
    <Response>
        <Connect>
            <Stream url="wss://${host}/stream" />
        </Connect>
    </Response>
    `;
    res.type('text/xml');
    res.send(twiml);
});

wss.on('connection', (ws, req) => {
    if (req.url !== '/stream') {
        ws.close();
        return;
    }

    console.log('Twilio Connected to Stream');
    let streamSid = null;

    const openaiWs = new WebSocket('wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview-2024-10-01', {
        headers: {
            'Authorization': \`Bearer \${process.env.OPENAI_API_KEY}\`,
            'OpenAI-Beta': 'realtime=v1'
        }
    });

    openaiWs.on('open', () => {
        console.log('Connected to OpenAI Realtime API');
        const sessionUpdate = {
            type: 'session.update',
            session: {
                instructions: SYSTEM_MESSAGE,
                voice: 'alloy',
                input_audio_format: 'g711_ulaw',
                output_audio_format: 'g711_ulaw',
                turn_detection: {
                    type: 'server_vad',
                }
            }
        };
        openaiWs.send(JSON.stringify(sessionUpdate));
    });

    ws.on('message', (message) => {
        const msg = JSON.parse(message);
        if (msg.event === 'start') {
            streamSid = msg.start.streamSid;
            console.log(\`Stream started: \${streamSid}\`);
        } else if (msg.event === 'media' && openaiWs.readyState === WebSocket.OPEN) {
            const audioAppend = {
                type: 'input_audio_buffer.append',
                audio: msg.media.payload
            };
            openaiWs.send(JSON.stringify(audioAppend));
        }
    });

    openaiWs.on('message', (data) => {
        const response = JSON.parse(data);
        if (response.type === 'response.audio.delta' && response.delta) {
            const audioPayload = {
                event: 'media',
                streamSid: streamSid,
                media: {
                    payload: response.delta
                }
            };
            ws.send(JSON.stringify(audioPayload));
        }
    });

    ws.on('close', () => {
        console.log('Twilio connection closed');
        if (openaiWs.readyState === WebSocket.OPEN) openaiWs.close();
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(\`Server is running on port \${PORT}\`);
});
