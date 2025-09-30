// src/swagger/swagger.config.ts
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('WhatsApp Messaging API')
    .setDescription('API documentation for WhatsApp messaging platform')
    .setVersion('1.0.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    }, 'JWT-auth') // 👈 tag for use in @ApiBearerAuth()
   
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'none', // collapsed endpoints by default
      displayRequestDuration: true,
      filter: true,
    },
    customSiteTitle: '🚀 WhatsApp API Docs',
    customCss: `
      .swagger-ui .topbar { display: none }
      .swagger-ui .info h1 { font-size: 2rem; font-weight: bold; }
      .swagger-ui .info .title { color: #10b981; } /* Tailwind emerald-500 */
      .swagger-ui .scheme-container { background-color: #f9fafb; }
    `,
  });
}
