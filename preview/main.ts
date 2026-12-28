import {mount} from 'svelte'
import App from '../src/views/report/App.svelte'
import {installMockHost} from '../src/views/report/devPreview.ts'

installMockHost()

const target = document.getElementById('app')
if (target) mount(App, {target})
