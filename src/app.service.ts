import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  /** Returns the health-check greeting exposed by the root endpoint. */
  getHello(): string {
    return 'Hello World!';
  }
}
