import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('/')
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('/health')
  @HttpCode(HttpStatus.OK)
  async health() {
    const result = await this.appService.checkHealth();
    return result;
  }
}
