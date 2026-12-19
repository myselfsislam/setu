import './styles/global.css';
import './styles/app.css';
import './styles/phone.css';
import './styles/wide.css';
import App from './App.svelte';
import { mount } from 'svelte';

const app = mount(App, { target: document.getElementById('app')! });

export default app;
