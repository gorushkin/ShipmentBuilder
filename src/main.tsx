import './index.css';
import { loadCommands } from '@/features/command-config';
import { mountApplication } from '@/integration/mount';

await loadCommands();

mountApplication(document.getElementById('root')!);
