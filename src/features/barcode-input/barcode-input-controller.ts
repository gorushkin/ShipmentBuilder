import { makeAutoObservable } from 'mobx';

export class BarcodeInputController {
    isExpanded = false;

    constructor() {
        makeAutoObservable(this);
    }

    toggle(): void {
        this.isExpanded = !this.isExpanded;
    }
}
